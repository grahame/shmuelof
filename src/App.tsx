import React from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { HashRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import {
    faAngleDoubleLeft,
    faAngleDoubleRight,
    faTachometerAlt,
    faGripLines,
    faPlay,
    faPause,
    faRepeat,
    faDownload,
    faBackwardStep,
    faForwardStep,
} from "@fortawesome/free-solid-svg-icons";
import {
    Button,
    ButtonToolbar,
    ButtonToggle,
    ButtonGroup,
    Dropdown,
    DropdownToggle,
    DropdownMenu,
    DropdownItem,
    Container,
    Row,
    Col,
    Input,
    FormFeedback,
} from "reactstrap";
import "./App.css";
import {
    Passage,
    books,
    legacyPathToRef,
    nextChapter,
    parsePassage,
    pathToRef,
    prettyRef,
    previousChapter,
    refToPath,
} from "./Bible";
import { Clip, downloadClips, loadClips } from "./Alignment";
import { Player, usePlayer } from "./Player";
import { ChapterText, SefariaResponse, TextCredits } from "./Sefaria";

const DEFAULT_REF = "Genesis 1";

const RATES = [
    { name: "Very Slow", value: 0.5 },
    { name: "Slow", value: 0.75 },
    { name: "Normal", value: 1.0 },
    { name: "Fast", value: 1.25 },
    { name: "Very Fast", value: 1.5 },
];

const formatTime = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, "0")}`;
};

const RateControl: React.FC<{ rate: number; setRate: (r: number) => void }> = ({ rate, setRate }) => {
    const [isOpen, setIsOpen] = React.useState(false);
    const name = RATES.find((r) => r.value === rate)?.name ?? `${rate}×`;
    return (
        <Dropdown isOpen={isOpen} toggle={() => setIsOpen(!isOpen)}>
            <DropdownToggle caret>
                <FontAwesomeIcon icon={faTachometerAlt} /> {name}
            </DropdownToggle>
            <DropdownMenu>
                {RATES.map((r) => (
                    <DropdownItem
                        key={r.value}
                        className={rate === r.value ? "active" : undefined}
                        onClick={() => setRate(r.value)}
                    >
                        {r.name}
                    </DropdownItem>
                ))}
            </DropdownMenu>
        </Dropdown>
    );
};

/** Free-text reference entry, e.g. "Isa 52:13-53:12" or "Ps 23; 121". */
const ReferenceInput: React.FC<{ value: string; onGo: (ref: string) => void }> = ({ value, onGo }) => {
    const [draft, setDraft] = React.useState(value);
    const [error, setError] = React.useState<string>();
    React.useEffect(() => {
        setDraft(value);
        setError(undefined);
    }, [value]);

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        const result = parsePassage(draft);
        if (result.ok) {
            setError(undefined);
            onGo(result.passage.ref);
        } else {
            setError(result.error);
        }
    };

    return (
        <form className="reference-form" onSubmit={submit}>
            <Input
                aria-label="Passage"
                className="bg-dark text-light"
                value={draft}
                invalid={error !== undefined}
                placeholder="e.g. Isa 52:13-53:12; Ps 23"
                onChange={(e) => {
                    setDraft(e.target.value);
                    setError(undefined);
                }}
                onFocus={(e) => e.target.select()}
            />
            {error ? <FormFeedback tooltip>{error}</FormFeedback> : null}
        </form>
    );
};

const Transport: React.FC<{ player: Player; clips: Clip[] | undefined | null; passage: Passage }> = ({
    player,
    clips,
    passage,
}) => {
    const [downloading, setDownloading] = React.useState(false);
    if (clips === null) {
        return <div className="transport text-muted">No aligned audio for this passage.</div>;
    }
    const ready = clips !== undefined;
    const download = () => {
        if (!clips) return;
        setDownloading(true);
        const name = `${passage.ref.replace(/:/g, ".").replace(/;/g, ",")} (Shmuelof).wav`;
        downloadClips(clips, name)
            .catch((e) => alert(`Unable to create clip: ${e}`))
            .finally(() => setDownloading(false));
    };
    const { current } = player;
    return (
        <div className="transport">
            <ButtonGroup size="sm" className="me-2">
                <Button title="Previous verse" disabled={!ready} onClick={() => player.stepVerse(-1)}>
                    <FontAwesomeIcon icon={faBackwardStep} />
                </Button>
                <Button
                    title={player.playing ? "Pause" : "Play"}
                    disabled={!ready}
                    onClick={player.playing ? player.pause : player.play}
                    className="play-button"
                >
                    <FontAwesomeIcon icon={player.playing ? faPause : faPlay} />
                </Button>
                <Button title="Next verse" disabled={!ready} onClick={() => player.stepVerse(1)}>
                    <FontAwesomeIcon icon={faForwardStep} />
                </Button>
            </ButtonGroup>
            <ButtonGroup size="sm" className="me-2">
                <ButtonToggle
                    title="Loop the passage"
                    className={player.loop ? "active" : undefined}
                    onClick={() => player.setLoop(!player.loop)}
                >
                    <FontAwesomeIcon icon={faRepeat} />
                </ButtonToggle>
                <Button title="Download the passage as a WAV file" disabled={!ready || downloading} onClick={download}>
                    <FontAwesomeIcon icon={faDownload} />
                    {downloading ? " Preparing…" : ""}
                </Button>
            </ButtonGroup>
            <input
                type="range"
                className="form-range seek"
                aria-label="Position in passage"
                min={0}
                max={player.total || 1}
                step={0.1}
                value={player.elapsed}
                disabled={!ready}
                onChange={(e) => player.seekElapsed(parseFloat(e.target.value))}
            />
            <span className="time ms-2">
                {formatTime(player.elapsed)} / {formatTime(player.total)}
            </span>
            <span className="now-reading ms-3">
                {current ? `${current.book} ${current.chapter}:${current.v}` : ready ? "" : "Loading audio…"}
            </span>
        </div>
    );
};

const Footer: React.FC = () => {
    return (
        <>
            <hr />
            <Row>
                <p>
                    English and Hebrew text from the Bible/Tanakh is taken from{" "}
                    <a target="_other" href="https://www.sefaria.org">
                        Sefaria
                    </a>
                    . Hebrew text is displayed using the{" "}
                    <a target="_other" href="https://www.sbl-site.org/educational/BiblicalFonts_SBLHebrew.aspx">
                        Society of Biblical Literature Hebrew font
                    </a>
                    . Recordings were downloaded from <a href="https://archive.org/">archive.org</a> - they were
                    entrusted to the Carmelites. You can find out more about Abraham Shmuelof on the site of{" "}
                    <a target="_other" href="http://individual.utoronto.ca/mfkolarcik/AbrahamShmuelof.html">
                        Michael Kolarcik
                    </a>
                    . This software was developed by Grahame Bowland, and is open source:{" "}
                    <a href="https://github.com/grahame/shmuelof/">github.com/grahame/shmuelof</a>
                </p>
            </Row>
        </>
    );
};

const absentVerses = (book: string, chapter: number) =>
    books.find((b) => b.name === book)?.chapters.find((c) => c.chapter === chapter)?.verses.gaps ?? [];

const PassagePage: React.FC = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const [interlinear, setInterlinear] = React.useState(false);
    const [rate, setRate] = React.useState(1.0);
    const [credits, setCredits] = React.useState<SefariaResponse>();

    const path = location.pathname;
    const legacy = legacyPathToRef(path);
    const parsed = React.useMemo(
        () => (path === "/" || legacy ? undefined : parsePassage(pathToRef(path))),
        [path, legacy],
    );
    const passage = parsed?.ok ? parsed.passage : undefined;

    // Send "/", old-style links and non-canonical spellings to the canonical URL.
    React.useEffect(() => {
        if (path === "/") {
            navigate(refToPath(DEFAULT_REF), { replace: true });
        } else if (legacy) {
            navigate(refToPath(legacy), { replace: true });
        } else if (passage && refToPath(passage.ref) !== path) {
            navigate(refToPath(passage.ref), { replace: true });
        }
    }, [path, legacy, passage, navigate]);

    React.useEffect(() => {
        document.title = passage ? `${prettyRef(passage.ref)} · Shmuelof` : "The Tanakh recorded by Shmuelof";
    }, [passage]);

    // undefined while loading, null if some chapter has no aligned audio
    const [clips, setClips] = React.useState<Clip[] | null>();
    React.useEffect(() => {
        let cancelled = false;
        setClips(undefined);
        if (passage) {
            loadClips(passage.segments).then((c) => !cancelled && setClips(c ?? null));
        }
        return () => {
            cancelled = true;
        };
    }, [passage]);

    const player = usePlayer(clips ?? undefined, rate);

    // The top bar wraps on narrow screens; keep the content clear of it.
    const topBar = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        const el = topBar.current;
        if (!el) return;
        const update = () => document.documentElement.style.setProperty("--top-bar", `${el.offsetHeight}px`);
        const observer = new ResizeObserver(update);
        observer.observe(el);
        update();
        return () => observer.disconnect();
    }, []);
    const go = (ref: string | undefined) => ref && navigate(refToPath(ref));

    const showHeadings = passage !== undefined && (passage.segments.length > 1 || passage.segments[0].from > 1);

    return (
        <>
            <div ref={topBar} className="fixed-top bg-dark text-light top-bar">
                <Row>
                    <Col xs={{ size: 10, offset: 1 }}>
                        <ButtonToolbar>
                            <ButtonGroup className="me-2">
                                <ButtonToggle
                                    className={interlinear ? "active" : undefined}
                                    onClick={() => setInterlinear(!interlinear)}
                                >
                                    <FontAwesomeIcon icon={faGripLines} /> Interlinear
                                </ButtonToggle>
                            </ButtonGroup>
                            <ButtonGroup className="me-2">
                                <RateControl rate={rate} setRate={setRate} />
                            </ButtonGroup>
                            <ButtonGroup className="reference-group">
                                <Button
                                    title="Previous chapter"
                                    disabled={!passage || !previousChapter(passage)}
                                    onClick={() => passage && go(previousChapter(passage))}
                                >
                                    <FontAwesomeIcon icon={faAngleDoubleLeft} />
                                </Button>
                                <ReferenceInput value={passage?.ref ?? pathToRef(path)} onGo={go} />
                                <Button
                                    title="Next chapter"
                                    disabled={!passage || !nextChapter(passage)}
                                    onClick={() => passage && go(nextChapter(passage))}
                                >
                                    <FontAwesomeIcon icon={faAngleDoubleRight} />
                                </Button>
                            </ButtonGroup>
                        </ButtonToolbar>
                    </Col>
                </Row>
                <Row>
                    <Col xs={{ size: 10, offset: 1 }}>
                        {passage ? <Transport player={player} clips={clips} passage={passage} /> : null}
                        <audio ref={player.audioRef} preload="auto" />
                    </Col>
                </Row>
            </div>
            <Container id="main">
                <Row className="mb-4 mt-4">
                    <Col xs={{ size: 12 }}>
                        {parsed && !parsed.ok ? <p className="text-danger">{parsed.error}</p> : null}
                        {passage
                            ? passage.sections.map((section, i) => (
                                  <section key={i} className="passage-section">
                                      {section.map((segment) => (
                                          <ChapterText
                                              key={`${segment.book} ${segment.chapter}`}
                                              segment={segment}
                                              showHeading={showHeadings}
                                              interlinear={interlinear}
                                              current={player.current}
                                              absent={absentVerses(segment.book, segment.chapter)}
                                              onVerseClick={clips ? player.playFromVerse : undefined}
                                              onLoaded={(r) => setCredits((c) => c ?? r)}
                                          />
                                      ))}
                                  </section>
                              ))
                            : null}
                        <TextCredits response={credits} />
                    </Col>
                </Row>
                <Footer />
            </Container>
        </>
    );
};

const App: React.FC = () => {
    return (
        <HashRouter>
            <Routes>
                <Route path="*" element={<PassagePage />} />
            </Routes>
        </HashRouter>
    );
};

export default App;
