import React from "react";
import axios from "axios";
import sanitize from "sanitize-html";
import { Row, Col } from "reactstrap";
import TextVersion from "./textVersion.json";
import { Segment } from "./Bible";
import { VerseId } from "./Player";

// The Hebrew text version is pinned so that it matches the version used to
// produce the audio alignments (see tools/align/README.md).
const hebrewVersionParam = encodeURIComponent(TextVersion.hebrew.replace(/ /g, "_"));

// this isn't complete, it's just a sketch of what we get back
// full docs at https://github.com/Sefaria/Sefaria-Project/wiki/API-Documentation#text-api
export type SefariaResponse = {
    he: Array<string>;
    text: Array<string>;
    heRef: string;
    heVersionSource: string;
    heVersionTitle: string;
    versionSource: string;
    versionTitle: string;
};

const cache = new Map<string, Promise<SefariaResponse>>();

/** One whole chapter; passages are cut from these so each chapter is fetched once. */
export const fetchChapter = (book: string, chapter: number): Promise<SefariaResponse> => {
    const ref = `${book} ${chapter}`;
    let p = cache.get(ref);
    if (!p) {
        p = axios
            .get<SefariaResponse>(
                "https://www.sefaria.org/api/texts/" +
                    encodeURIComponent(ref) +
                    "?context=0&commentary=0&vhe=" +
                    hebrewVersionParam,
                { timeout: 10000 },
            )
            .then((r) => r.data);
        p.catch(() => cache.delete(ref));
        cache.set(ref, p);
    }
    return p;
};

// Sefaria gives some version titles in capitals ("THE JPS TANAKH: ...").
// Title-case shouty words, keeping short acronyms like "JPS".
export const softenCaps = (title: string) =>
    title.replace(/\b[A-Z]{3,}\b/g, (w) => (w.length > 3 || w === "THE" ? w[0] + w.slice(1).toLowerCase() : w));

const cleanup = (s: string, cn: string) => {
    const inner = {
        __html: sanitize(s, {
            allowedTags: ["b", "em", "strong", "small"],
            allowedAttributes: {},
            // throw away sefaria footnotes
            nonTextTags: ["sup", "i", "style", "script", "textarea", "option", "noscript"],
        }),
    };
    return <div className={cn} dangerouslySetInnerHTML={inner}></div>;
};

type VerseProps = {
    interlinear: boolean;
    number: number;
    hebrew: string;
    english: string;
    current: boolean;
    onNumberClick?: (verse: number) => void;
};

const Verse: React.FunctionComponent<VerseProps> = ({
    number,
    hebrew,
    english,
    interlinear,
    current,
    onNumberClick,
}) => {
    const rowRef = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        if (current && rowRef.current) {
            rowRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
    }, [current]);

    return (
        <div ref={rowRef} className={current ? "verse-row current" : "verse-row"}>
            <Row>
                <Col xs={{ size: 10, offset: 1 }}>
                    {cleanup(hebrew, "biblical-hebrew text-end")}
                    {interlinear ? cleanup(english, "english interlinear text-left") : null}
                </Col>
                <Col xs={{ size: 1 }}>
                    {onNumberClick ? (
                        <button
                            type="button"
                            className="verse-number"
                            title="Play from this verse"
                            onClick={() => onNumberClick(number)}
                        >
                            {number}
                        </button>
                    ) : (
                        number
                    )}
                </Col>
            </Row>
        </div>
    );
};

type ChapterTextProps = {
    segment: Segment;
    showHeading: boolean;
    interlinear: boolean;
    current: VerseId | undefined;
    absent: ReadonlyArray<number>;
    onVerseClick?: (book: string, chapter: number, verse: number) => void;
    onLoaded?: (response: SefariaResponse) => void;
};

export const ChapterText: React.FC<ChapterTextProps> = ({
    segment,
    showHeading,
    interlinear,
    current,
    absent,
    onVerseClick,
    onLoaded,
}) => {
    const { book, chapter, from, to } = segment;
    const [response, setResponse] = React.useState<SefariaResponse>();
    const [error, setError] = React.useState<string>();

    React.useEffect(() => {
        let cancelled = false;
        setResponse(undefined);
        setError(undefined);
        fetchChapter(book, chapter)
            .then((r) => {
                if (cancelled) return;
                setResponse(r);
                onLoaded?.(r);
            })
            .catch(() => !cancelled && setError(`Unable to retrieve ${book} ${chapter} from Sefaria.`));
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [book, chapter]);

    const heading = showHeading ? (
        <h2 className="chapter-heading">
            {book} {chapter}
            {from > 1 || (response && to < response.he.length) ? (
                <small>
                    :{from}
                    {to > from ? `–${to}` : ""}
                </small>
            ) : null}
        </h2>
    ) : null;

    if (error) {
        return (
            <>
                {heading}
                <p>{error}</p>
            </>
        );
    }
    if (!response) {
        return (
            <>
                {heading}
                <p className="text-muted">Retrieving {`${book} ${chapter}`}…</p>
            </>
        );
    }

    const verses = [];
    for (let v = from; v <= Math.min(to, response.he.length); v++) {
        verses.push(
            <Verse
                key={v}
                number={v}
                interlinear={interlinear}
                hebrew={response.he[v - 1]}
                english={response.text[v - 1] ?? ""}
                current={current?.book === book && current.chapter === chapter && current.v === v}
                onNumberClick={onVerseClick && !absent.includes(v) ? (n) => onVerseClick(book, chapter, n) : undefined}
            />,
        );
    }
    return (
        <>
            {heading}
            {verses}
        </>
    );
};

export const TextCredits: React.FC<{ response: SefariaResponse | undefined }> = ({ response }) =>
    response ? (
        <>
            <p>
                Hebrew:{" "}
                <a target="_other" href={response.heVersionSource}>
                    {response.heVersionTitle}
                </a>
            </p>
            <p>
                English translation:{" "}
                <a target="_other" href={response.versionSource}>
                    {softenCaps(response.versionTitle)}
                </a>
            </p>
        </>
    ) : null;
