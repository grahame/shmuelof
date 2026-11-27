import React from "react";
import { Clip } from "./Alignment";

export type VerseId = { book: string; chapter: number; v: number };

export type Player = {
    audioRef: React.RefObject<HTMLAudioElement | null>;
    playing: boolean;
    /** the verse being read, if any */
    current: VerseId | undefined;
    /** seconds into the passage, and its total length */
    elapsed: number;
    total: number;
    loop: boolean;
    setLoop: (loop: boolean) => void;
    play: () => void;
    pause: () => void;
    playFromVerse: (book: string, chapter: number, v: number) => void;
    stepVerse: (delta: number) => void;
    seekElapsed: (seconds: number) => void;
};

const clipLength = (c: Clip) => c.end - c.start;

const verseIn = (clip: Clip, t: number) =>
    clip.verses.find((v) => !v.absent && t >= v.start && t < v.end) ??
    // in the pause after a clip's last verse, stay on that verse
    (t >= clip.end - 0.05 ? clip.verses[clip.verses.length - 1] : undefined);

/**
 * Plays a list of clips as one continuous passage through a single <audio>
 * element, switching recordings at chapter boundaries. Each clip begins and
 * ends in the reader's pause between verses, so the joins are not audible.
 */
export const usePlayer = (clips: Clip[] | undefined, rate: number): Player => {
    const audioRef = React.useRef<HTMLAudioElement>(null);
    const [playing, setPlaying] = React.useState(false);
    const [current, setCurrent] = React.useState<VerseId>();
    const [elapsed, setElapsed] = React.useState(0);
    const [loop, setLoop] = React.useState(false);

    // Mutable playback state for the animation-frame loop.
    const st = React.useRef({ clips, index: 0, loop, rate, seeking: false, wantPlay: false });
    st.current.clips = clips;
    st.current.loop = loop;
    st.current.rate = rate;

    const total = clips ? clips.reduce((n, c) => n + clipLength(c), 0) : 0;

    const applyRate = React.useCallback(() => {
        const audio = audioRef.current;
        if (audio) {
            audio.defaultPlaybackRate = st.current.rate;
            audio.playbackRate = st.current.rate;
        }
    }, []);
    React.useEffect(applyRate, [rate, applyRate]);

    // Warm the browser cache with the next chapter's recording.
    const preloaded = React.useRef<HTMLAudioElement | null>(null);
    const preloadAfter = (index: number) => {
        const { clips } = st.current;
        const next = clips?.slice(index + 1).find((c) => c.url !== clips[index].url);
        if (next && preloaded.current?.src !== next.url) {
            const a = new Audio();
            a.preload = "auto";
            a.src = next.url;
            preloaded.current = a;
        }
    };

    /** Move to clip `index` at time `t` in its recording, optionally playing. */
    const goTo = React.useCallback((index: number, t: number, autoplay: boolean) => {
        const audio = audioRef.current;
        const clip = st.current.clips?.[index];
        if (!audio || !clip) return;
        st.current.index = index;
        st.current.wantPlay = autoplay;
        const start = () => {
            audio.currentTime = t;
            st.current.seeking = false;
            if (st.current.wantPlay) {
                audio.play().catch(() => setPlaying(false));
            }
        };
        if (audio.src !== clip.url) {
            st.current.seeking = true;
            audio.src = clip.url;
            audio.addEventListener(
                "loadedmetadata",
                () => {
                    applyRate();
                    start();
                },
                { once: true },
            );
            audio.load();
        } else {
            start();
        }
        preloadAfter(index);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // A new passage: stop, and cue up its first clip.
    React.useEffect(() => {
        audioRef.current?.pause();
        setPlaying(false);
        setCurrent(undefined);
        setElapsed(0);
        if (clips && clips.length > 0) {
            goTo(0, clips[0].start, false);
        }
    }, [clips, goTo]);

    // Follow playback on animation frames (timeupdate only fires every ~250ms),
    // moving to the next clip when one ends.
    React.useEffect(() => {
        let frame = 0;
        const tick = () => {
            frame = requestAnimationFrame(tick);
            const audio = audioRef.current;
            const { clips, index, seeking } = st.current;
            if (!audio || !clips || seeking) return;
            const clip = clips[index];
            if (!clip) return;
            const t = audio.currentTime;
            // Browsers estimate MP3 durations a little differently from the decoder
            // used for alignment, so a chapter's last verse can run past the point
            // where the browser says the recording has ended.
            const finished = (!audio.paused && t >= clip.end) || (audio.ended && st.current.wantPlay);
            if (finished) {
                if (index + 1 < clips.length) {
                    const next = clips[index + 1];
                    // contiguous verses in the same recording just keep playing
                    if (next.url === clip.url && Math.abs(next.start - clip.end) < 0.01) {
                        st.current.index = index + 1;
                    } else {
                        goTo(index + 1, next.start, true);
                    }
                } else if (st.current.loop) {
                    goTo(0, clips[0].start, true);
                } else {
                    st.current.wantPlay = false;
                    audio.pause();
                    audio.currentTime = Math.min(clip.end, audio.duration || clip.end) - 0.01;
                }
                return;
            }
            const v = verseIn(clip, t);
            setCurrent((prev) =>
                v && prev?.book === clip.book && prev.chapter === clip.chapter && prev.v === v.v
                    ? prev
                    : v && { book: clip.book, chapter: clip.chapter, v: v.v },
            );
            const before = clips.slice(0, index).reduce((n, c) => n + clipLength(c), 0);
            setElapsed(before + Math.min(Math.max(0, t - clip.start), clipLength(clip)));
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [goTo]);

    // Mirror the element's play state (including the media keys and OS controls).
    React.useEffect(() => {
        const audio = audioRef.current;
        if (!audio) return;
        const on = () => setPlaying(true);
        const off = () => setPlaying(false);
        audio.addEventListener("play", on);
        audio.addEventListener("pause", off);
        return () => {
            audio.removeEventListener("play", on);
            audio.removeEventListener("pause", off);
        };
    }, []);

    const play = () => {
        const audio = audioRef.current;
        const { clips, index } = st.current;
        if (!audio || !clips?.length) return;
        const clip = clips[index];
        // at the very end, start again from the top
        if (index === clips.length - 1 && (audio.ended || audio.currentTime >= clip.end - 0.05)) {
            goTo(0, clips[0].start, true);
        } else {
            st.current.wantPlay = true;
            if (!st.current.seeking) {
                audio.play().catch(() => setPlaying(false));
            }
        }
    };

    const pause = () => {
        st.current.wantPlay = false;
        audioRef.current?.pause();
    };

    const playFromVerse = (book: string, chapter: number, v: number) => {
        const { clips } = st.current;
        const index = clips?.findIndex(
            (c) => c.book === book && c.chapter === chapter && c.verses.some((x) => x.v === v),
        );
        if (!clips || index === undefined || index < 0) return;
        const verse = clips[index].verses.find((x) => x.v === v)!;
        if (verse.absent) return;
        goTo(index, verse.start, true);
    };

    /** All verses of the passage in order, with their clip. */
    const flatVerses = () =>
        (st.current.clips ?? []).flatMap((clip, index) =>
            clip.verses.filter((v) => !v.absent).map((v) => ({ index, clip, v })),
        );

    const stepVerse = (delta: number) => {
        const all = flatVerses();
        if (all.length === 0) return;
        const at = all.findIndex(
            (x) => current && x.clip.book === current.book && x.clip.chapter === current.chapter && x.v.v === current.v,
        );
        const target = all[Math.min(all.length - 1, Math.max(0, (at < 0 ? 0 : at) + delta))];
        goTo(target.index, target.v.start, !audioRef.current?.paused || st.current.wantPlay);
    };

    const seekElapsed = (seconds: number) => {
        const { clips } = st.current;
        if (!clips) return;
        let remaining = seconds;
        for (let i = 0; i < clips.length; i++) {
            const len = clipLength(clips[i]);
            if (remaining <= len || i === clips.length - 1) {
                goTo(i, clips[i].start + Math.min(remaining, len), !audioRef.current?.paused);
                return;
            }
            remaining -= len;
        }
    };

    return {
        audioRef,
        playing,
        current,
        elapsed,
        total,
        loop,
        setLoop,
        play,
        pause,
        playFromVerse,
        stepVerse,
        seekElapsed,
    };
};
