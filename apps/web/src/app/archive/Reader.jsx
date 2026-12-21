import { useLayoutEffect, useRef } from "react";
import Link from "next/link";
import books from "../../../public/books.json";
import Quote from "./Quote";
import { Icon } from "@/vendor/Icon";

const number = (i) => String(i + 1).padStart(2, "0");

export default function Reader({ selection, change, close }) {
  const { index, x, y, photo } = selection;
  const dialog = useRef(null),
    pages = useRef(null);
  const book = books[index];
  const turn = (dir) =>
    change((current) => ({
      ...current,
      index: (current.index + dir + books.length) % books.length,
      photo: null,
    }));
  useLayoutEffect(() => {
    const root = dialog.current;
    root.showModal();
    const reduce = matchMedia("(prefers-reduced-motion:reduce)").matches;
    const cx = Math.min(0.97, Math.max(0.03, x ?? 0.5)) * 100,
      cy = Math.min(0.97, Math.max(0.03, y ?? 0.5)) * 100;
    const anim =
      !reduce &&
      root.animate?.(
        [
          {
            clipPath:
              "inset(" +
              Math.max(0, cy - 12) +
              "% " +
              Math.max(0, 92 - cx) +
              "% " +
              Math.max(0, 88 - cy) +
              "% " +
              Math.max(0, cx - 8) +
              "% round 12px)",
            transform: "rotate(-3deg)",
          },
          { clipPath: "inset(0% 0% 0% 0% round 0px)", transform: "none" },
        ],
        { duration: 495, easing: "cubic-bezier(.6,0,.17,1)" },
      );
    return () => {
      if (anim) anim.cancel();
      root.close();
    };
  }, [x, y]);
  useLayoutEffect(() => {
    pages.current.scrollTop = 0;
  }, [index]);
  return (
    <dialog
      className="reader"
      ref={dialog}
      aria-labelledby="chapter-heading"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if (e.target.closest("input,select,textarea")) return;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          turn(e.key === "ArrowRight" ? 1 : -1);
        }
      }}
    >
      <header className="reading-bar">
        <button onClick={close} aria-label="Close chapter">
          <Icon name="x" size={16} />
          Close
        </button>
        <Link href="/" aria-label="Giftavo home">
          <img src="/Wordmark.png" alt="Giftavo" width="126" />
        </Link>
        <nav aria-label="Chapter navigation">
          <button aria-label="Previous chapter" onClick={() => turn(-1)}>
            <Icon name="arrow-left" size={17} />
          </button>
          <span aria-live="polite">{number(index)} / 12</span>
          <button aria-label="Next chapter" onClick={() => turn(1)}>
            <Icon name="arrow-right" size={17} />
          </button>
        </nav>
      </header>
      <div
        className="reading-pages"
        ref={pages}
        tabIndex={0}
        aria-label="Chapter content"
      >
        <article key={index}>
          <div className="reading-intro">
            <small>
              {book.topic} &nbsp; / &nbsp; Chapter {number(index)}
            </small>
            <h2 id="chapter-heading">{book.title}</h2>
            <p>{book.intro}</p>
          </div>
          <figure className="bookplate">
            <img
              src={"/archive/" + (photo ?? "volume" + book.cover) + ".webp"}
              alt=""
            />
            <figcaption>
              <span>Giftavo</span>
              <i></i>
              {book.subtitle}
            </figcaption>
          </figure>
          <div className="reading-text">
            {index === 11 && <Quote />}
            {book.sections.map(([label, body, format]) => (
              <section key={label}>
                <h3>{label}</h3>
                <p>{body}</p>
                {format && (
                  <a className="format-link" href={"/dashboard/?new=" + format}>
                    Create{" "}
                    {format === "group"
                      ? "a group gift"
                      : format === "bundle"
                        ? "a bundle"
                        : format === "monthly"
                          ? "a monthly gift"
                          : "a single gift"}{" "}
                    ↗
                  </a>
                )}
              </section>
            ))}
            <div className="reading-foot">
              <a href="/dashboard/">Dashboard ↗</a>
              <button
                onClick={() => {
                  turn(1);
                  dialog.current
                    .querySelector("header button")
                    .focus({ preventScroll: true });
                }}
              >
                {index === 11 ? "First chapter" : "Next chapter"}{" "}
                <Icon name="arrow-right" size={15} />
              </button>
            </div>
          </div>
        </article>
      </div>
    </dialog>
  );
}
