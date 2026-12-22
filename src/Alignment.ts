import { Segment, audioUrl } from "./Bible";

// Produced by tools/align/align.py; see tools/align/README.md
export type VerseTiming = {
    v: number;
    start: number;
    end: number;
    conf: number | null;
    /** in the verse numbering but not in the text or the recording (e.g. Joshua 21:36-37) */
    absent?: boolean;
};

export type Alignment = {
    book: string;
    chapter: number;
    duration: number;
    textVersion: string;
    verses: Array<VerseTiming>;
};

/** Must match slug() in tools/align/align.py */
export const alignmentSlug = (book: string, chapter: number) => `${book.toLowerCase().replace(/ /g, "_")}-${chapter}`;

const cache = new Map<string, Promise<Alignment | undefined>>();

export const loadAlignment = (book: string, chapter: number): Promise<Alignment | undefined> => {
    const key = alignmentSlug(book, chapter);
    let p = cache.get(key);
    if (!p) {
        const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");
        p = fetch(`${base}alignments/${key}.json`)
            .then((r) => (r.ok ? r.json() : undefined))
            .catch(() => undefined);
        cache.set(key, p);
    }
    return p;
};

/** One stretch of one chapter's recording. A passage plays as a list of these. */
export type Clip = {
    book: string;
    chapter: number;
    url: string;
    start: number;
    end: number;
    verses: VerseTiming[];
};

/** Clips for a passage, or undefined if any chapter lacks audio or an alignment. */
export const loadClips = async (segments: Segment[]): Promise<Clip[] | undefined> => {
    const clips: Clip[] = [];
    for (const s of segments) {
        const [alignment, url] = [await loadAlignment(s.book, s.chapter), audioUrl(s.book, s.chapter)];
        if (!alignment || !url || alignment.verses.length < s.to) return undefined;
        const verses = alignment.verses.slice(s.from - 1, s.to);
        clips.push({
            book: s.book,
            chapter: s.chapter,
            url,
            start: verses[0].start,
            end: verses[verses.length - 1].end,
            verses,
        });
    }
    return clips;
};

const encodeWav = (data: Float32Array, rate: number): Blob => {
    const out = new DataView(new ArrayBuffer(44 + data.length * 2));
    const str = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
    str(0, "RIFF");
    out.setUint32(4, 36 + data.length * 2, true);
    str(8, "WAVE");
    str(12, "fmt ");
    out.setUint32(16, 16, true);
    out.setUint16(20, 1, true); // PCM
    out.setUint16(22, 1, true); // mono
    out.setUint32(24, rate, true);
    out.setUint32(28, rate * 2, true);
    out.setUint16(32, 2, true);
    out.setUint16(34, 16, true);
    str(36, "data");
    out.setUint32(40, data.length * 2, true);
    for (let i = 0; i < data.length; i++) {
        const x = Math.max(-1, Math.min(1, data[i]));
        out.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
    }
    return new Blob([out], { type: "audio/wav" });
};

/** Decode each chapter recording, cut out the clips, join them and save as one WAV file. */
export const downloadClips = async (clips: Clip[], filename: string) => {
    const ctx = new AudioContext();
    try {
        const decoded = new Map<string, AudioBuffer>();
        const parts: Float32Array[] = [];
        for (const clip of clips) {
            let buffer = decoded.get(clip.url);
            if (!buffer) {
                const bytes = await (await fetch(clip.url)).arrayBuffer();
                buffer = await ctx.decodeAudioData(bytes);
                decoded.set(clip.url, buffer);
            }
            const rate = buffer.sampleRate;
            const s0 = Math.max(0, Math.floor(clip.start * rate));
            const s1 = Math.min(buffer.length, Math.ceil(clip.end * rate));
            parts.push(buffer.getChannelData(0).slice(s0, s1));
        }
        const joined = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
        let offset = 0;
        for (const p of parts) {
            joined.set(p, offset);
            offset += p.length;
        }
        const a = document.createElement("a");
        a.href = URL.createObjectURL(encodeWav(joined, ctx.sampleRate));
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } finally {
        ctx.close();
    }
};
