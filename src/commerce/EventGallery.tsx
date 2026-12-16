import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { supabase } from "../lib/supabase";
import type { ProjectMedia, ProjectView } from "./eventVisitModel";
import "./event-gallery.css";

type Item = ProjectMedia["items"][number];
type Props = { p: ProjectView; open: (key: string) => void };
function dateLabel(item: Item) {
  return (
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Dubai",
    }).format(new Date(item.date + "T12:00:00+04:00")) +
    (item.time ? " · " + item.time + " Dubai" : "")
  );
}
function useAsset(id: string, key: string, poster: boolean, visible: boolean) {
  const [url, set] = useState("");
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    const { signal } = controller;
    let local = "";
    async function load() {
      set("");
      fail(false);
      const { data } = await supabase.auth.getSession();
      const result = await fetch("/api/project-media", {
        method: "POST",
        cache: "no-store",
        signal,
        headers: {
          "Content-Type": "application/json",
          ...(data.session
            ? { Authorization: "Bearer " + data.session.access_token }
            : {}),
        },
        body: JSON.stringify({ id, key, poster }),
      });
      if (
        !result.ok ||
        !["image/jpeg", "video/mp4"].includes(
          result.headers.get("Content-Type")?.split(";")[0] || "",
        )
      )
        throw Error();
      const bytes = await result.blob();
      if (signal.aborted) return;
      local = URL.createObjectURL(bytes);
      set(local);
    }
    void load().catch(() => {
      if (!signal.aborted) fail(true);
    });
    return () => {
      controller.abort();
      if (local) URL.revokeObjectURL(local);
    };
  }, [id, key, poster, visible, attempt]);
  return { url, failed, retry: () => retry((n) => n + 1) };
}
export function GalleryCover({
  p,
  show,
}: {
  p: ProjectView;
  show: () => void;
}) {
  const media = p.media!;
  const { url } = useAsset(p.id, media.banner, false, true);
  const [host, partner] = media.brand.split(" · ");
  return (
    <div className="eg-cover">
      {url && <img src={url} alt="" />}
      <div>
        <small>Private project</small>
        <h2>
          {host}
          {partner && (
            <>
              <span aria-hidden="true"> · </span>
              <em>{partner}</em>
            </>
          )}
        </h2>
        <button type="button" onClick={show}>
          View gallery <span aria-hidden="true">↗</span>
        </button>
      </div>
    </div>
  );
}
function Tile({
  id,
  item,
  open,
}: {
  id: string;
  item: Item;
  open: Props["open"];
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [visible, reveal] = useState(false);
  useEffect(() => {
    if (!ref.current || !("IntersectionObserver" in window)) {
      reveal(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          reveal(true);
          observer.disconnect();
        }
      },
      { rootMargin: "160px" },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const { url, failed } = useAsset(id, item.id, true, visible);
  return (
    <button
      type="button"
      ref={ref}
      className="eg-tile"
      aria-haspopup="dialog"
      onClick={() => open(item.id)}
    >
      <span className="eg-thumb">
        {url ? <img alt="" src={url} /> : failed ? "Open to view" : null}
        <span>{item.kind === "video" ? "▶ Video" : "Photo"}</span>
      </span>
      <span className="eg-caption">
        <small>{dateLabel(item)}</small>
        <strong>{item.title}</strong>
      </span>
    </button>
  );
}
export function GalleryGrid({ p, open, row }: { row?: string } & Props) {
  const media = p.media!;
  const items = media.items.filter(
    (i) => i.id !== media.banner && (!row || i.row === row),
  );
  if (!items.length) return null;
  return (
    <section className={"eg-list" + (row ? " eg-inline" : "")}>
      {!row && (
        <div className="ep-between">
          <h3>Visit photos and videos</h3>
          <span>{items.length} items</span>
        </div>
      )}
      <div className="eg-tiles">
        {items.map((item) => (
          <Tile key={item.id} id={p.id} item={item} open={open} />
        ))}
      </div>
      {!row && <p className="eg-rights">{media.rights}</p>}
    </section>
  );
}
function Frame({
  id,
  item,
  rights,
}: {
  id: string;
  item: Item;
  rights: string;
}) {
  const { url, retry, failed } = useAsset(id, item.id, false, true);
  const [zoom, scale] = useState(1);
  const surface = useRef<HTMLDivElement>(null);
  const video = item.kind === "video";
  const filename =
    item.date +
    "-" +
    item.title
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 78) +
    (video ? ".mp4" : ".jpg");
  function saveNote() {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob(
        [[item.title, dateLabel(item), item.note, rights].join("\r\n\r\n")],
        { type: "text/plain;charset=utf-8" },
      ),
    );
    link.download = filename.slice(0, -4) + ".txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  function adjust(next: number) {
    scale(next);
    requestAnimationFrame(() => {
      const el = surface.current;
      if (el)
        el.scrollTo(
          (el.scrollWidth - el.clientWidth) / 2,
          (el.scrollHeight - el.clientHeight) / 2,
        );
    });
  }
  return (
    <>
      <div
        className={video ? "eg-stage eg-video" : "eg-stage"}
        ref={surface}
        tabIndex={0}
        aria-label={
          video ? "Video player" : "Photo. Scroll to pan when enlarged."
        }
      >
        {!url ? (
          failed ? (
            <button onClick={retry}>Media unavailable · Retry</button>
          ) : (
            <span role="status">Loading {item.kind}…</span>
          )
        ) : video ? (
          <video
            src={url}
            playsInline
            controls
            preload="metadata"
            aria-label={item.title}
          />
        ) : (
          <img
            alt={item.title}
            src={url}
            style={{
              width: zoom * 100 + "%",
              height: zoom * 100 + "%",
              cursor: zoom === 1 ? "zoom-in" : "zoom-out",
            }}
            onDoubleClick={() => adjust(zoom === 1 ? 2 : 1)}
          />
        )}
      </div>
      <div className="eg-info">
        <div className="ep-between">
          <small>{dateLabel(item)}</small>
          <div className="ep-tools">
            {!video && url && (
              <>
                <button
                  type="button"
                  aria-label="Zoom out"
                  disabled={zoom === 1}
                  onClick={() => adjust(zoom - 0.5)}
                >
                  −
                </button>
                <button
                  type="button"
                  aria-label="Reset zoom"
                  onClick={() => adjust(1)}
                >
                  {zoom * 100}%
                </button>
                <button
                  type="button"
                  aria-label="Zoom in"
                  disabled={zoom >= 4}
                  onClick={() => adjust(zoom + 0.5)}
                >
                  +
                </button>
              </>
            )}
            {url && (
              <>
                {" "}
                <a href={url} download={filename}>
                  Download {item.kind} ↓
                </a>
                <button type="button" onClick={saveNote}>
                  Save note ↓
                </button>
              </>
            )}
          </div>
        </div>
        <h3 id="eg-title">{item.title}</h3>
        <p>{item.note}</p>
        <p className="eg-rights">{rights}</p>
      </div>
    </>
  );
}
export function GalleryViewer({
  p,
  selected,
  open,
  close,
}: { selected: string; close: () => void } & Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const media = p.media!;
  const items = media.items.filter((i) => i.id !== media.banner);
  const index = items.findIndex((x) => x.id === selected);
  const move = (step: number) =>
    open(items[(index + step + items.length) % items.length].id);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  function keys(e: KeyboardEvent<HTMLDialogElement>) {
    if (
      e.target instanceof HTMLVideoElement ||
      (e.target instanceof HTMLDivElement &&
        e.target.scrollWidth > e.target.clientWidth)
    )
      return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      move(e.key === "ArrowLeft" ? -1 : 1);
    }
  }
  if (index < 0) return null;
  return (
    <dialog
      ref={ref}
      className="eg-dialog"
      aria-labelledby="eg-title"
      onCancel={close}
      onKeyDown={keys}
    >
      <div className="eg-bar">
        <button
          type="button"
          aria-label="Previous item"
          onClick={() => move(-1)}
        >
          ←
        </button>
        <span aria-live="polite">
          {index + 1} / {items.length}
        </span>
        <button type="button" aria-label="Next item" onClick={() => move(1)}>
          →
        </button>
        <button type="button" onClick={close}>
          Close ×
        </button>
      </div>
      <Frame
        key={selected}
        id={p.id}
        item={items[index]}
        rights={media.rights}
      />
    </dialog>
  );
}
