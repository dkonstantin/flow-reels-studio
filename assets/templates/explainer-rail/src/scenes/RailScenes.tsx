import React from "react";
import { interpolate } from "remotion";
import tl from "../timeline.json";
import { C, SANS, MONO, SERIF, STAGE } from "../theme";
import { Card, Pill } from "../components/Card";
import { Avatar } from "../components/Avatar";
import { clamp, useT, usePop, prog, wordAt, chapter, Whip, MBlur, easeInOut } from "../lib";

const Stage: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ position: "absolute", left: STAGE.left, top: STAGE.top, width: STAGE.right - STAGE.left, height: STAGE.bottom - STAGE.top }}>{children}</div>
);
const Pop: React.FC<{ at: number; style?: React.CSSProperties; children: React.ReactNode; from?: number }> = ({ at, style, children, from = 0.85 }) => {
  const p = usePop(at);
  return <div style={{ ...style, opacity: Math.min(1, p * 1.5), transform: `${style?.transform ?? ""} scale(${from + (1 - from) * p}) translateY(${(1 - p) * 14}px)` }}>{children}</div>;
};

/* 01 Script: a markdown doc whose chapter lines type in, then chapter chips pop */
export const ScriptDoc: React.FC = () => {
  const t = useT();
  const ch = chapter("script");
  const lines = ["# Ролик: как это устроено", "01  Сценарий", "02  Озвучка", "03  Тайминги слов", "04  Таймлайн", "05  Субтитры ...", "➔ одна мысль на главу"];
  const t0 = ch.start + 0.3, span = (wordAt("script", ["главы", "chapters"]) - t0) + 0.4;

  return (
    <Stage>
      <Pop at={ch.start + 0.1} style={{ position: "absolute", left: 15, top: 10, width: 530 }}>
        <Card style={{ overflow: "hidden" }}>
          <div style={{ padding: "14px 18px", borderBottom: `1.5px solid ${C.line}`, fontFamily: MONO, fontWeight: 600, fontSize: 16, display: "flex", gap: 9, alignItems: "center" }}>
            <span style={{ width: 12, height: 12, borderRadius: 6, background: "#ff6159" }} />
            <span style={{ width: 12, height: 12, borderRadius: 6, background: "#ffbd2e" }} />
            <span style={{ width: 12, height: 12, borderRadius: 6, background: "#28c941" }} />
            <span style={{ marginLeft: 8 }}>script.md</span>
          </div>
          <div style={{ padding: "14px 0 20px" }}>
            {lines.map((l, i) => {
              const p = prog(t, t0 + (i / lines.length) * span, t0 + ((i + 1) / lines.length) * span);
              const hl = i === lines.length - 1 && t > wordAt("script", ["мысли", "idea"]);
              return (
                <div key={i} style={{ display: "flex", gap: 16, padding: "7px 18px", fontFamily: MONO, fontSize: 18, background: hl ? C.accentSoft : "transparent", color: i === 0 ? C.accent : C.ink, fontWeight: i === 0 ? 700 : 400 }}>
                  <span style={{ color: C.faint, width: 18 }}>{i + 1}</span>
                  <span>{l.slice(0, Math.round(l.length * p))}{p > 0 && p < 1 ? "▍" : ""}</span>
                </div>
              );
            })}
          </div>
        </Card>
      </Pop>
    </Stage>
  );
};

/* 02 Voiceover: record vs generate toggle + live waveform */
export const Voice: React.FC = () => {
  const t = useT();
  const ch = chapter("voice");
  const gen = t > wordAt("voice", ["генерируем", "generate"]);
  const bars = Array.from({ length: 34 }, (_, i) => 0.25 + 0.75 * Math.abs(Math.sin(i * 1.7 + t * 9) * Math.sin(i * 0.43 + t * 3.1)));
  const fast = t > wordAt("voice", ["темп", "fast"]);

  return (
    <Stage>
      <Pop at={ch.start + 0.1} style={{ position: "absolute", left: 15, top: 20, width: 530 }}>
        <Card style={{ padding: 26 }}>
          <div style={{ display: "flex", background: "#f3f2f3", borderRadius: 14, padding: 5, marginBottom: 24 }}>
            {["●  Запись", "✦  Генерация"].map((l, i) => (
              <div key={i} style={{ flex: 1, textAlign: "center", padding: "14px 0", borderRadius: 10, fontWeight: 700, fontSize: 20, background: (i === 1) === gen ? C.accent : "transparent", color: (i === 1) === gen ? "#fff" : C.muted }}>
                {l}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <div style={{ width: 72, height: 72, borderRadius: 36, background: C.accent, display: "grid", placeItems: "center", boxShadow: `0 6px 18px ${C.accentGlow}` }}>
              <svg width="30" height="30" viewBox="0 0 24 24"><path d="M7 4 L20 12 L7 20Z" fill="#fff" /></svg>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 5, height: 72 }}>
              {bars.map((b, i) => (
                <div key={i} style={{ width: 6, height: 70 * b, borderRadius: 3, background: i / bars.length < prog(t, ch.start, ch.end, (x) => x) ? C.accent : C.accentSoft }} />
              ))}
            </div>
          </div>
          <div style={{ marginTop: 20, display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: 16, color: C.muted }}>
            <span>voice.mp3</span>
            <span style={{ color: fast ? C.accent : C.muted, fontWeight: 700 }}>{fast ? "темп 1.1x" : "темп 1.0x"}</span>
          </div>
        </Card>
      </Pop>
    </Stage>
  );
};

/* 03 Word timings: word chips with timestamps */
export const Timings: React.FC = () => {
  const t = useT();
  const ci = tl.chapters.findIndex((c) => c.id === "timings");
  const words = tl.words.filter((w) => w.ch === ci);

  return (
    <Stage>
      <Pop at={tl.chapters[ci].start + 0.05} style={{ position: "absolute", left: 15, top: 10, width: 530 }}>
        <Card style={{ padding: 22 }}>
          <div style={{ fontFamily: MONO, fontSize: 15, color: C.muted, marginBottom: 14 }}>words.json</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {words.map((w, i) => {
              const p = prog(t, w.s - 0.05, w.s + 0.15);
              const key = /timestamp|word|слово|тайминг|whisper|таймкод/i.test(w.w);
              return (
                <div key={i} style={{ opacity: p, transform: `translateY(${(1 - p) * 10}px)`, padding: "8px 14px", borderRadius: 12, border: `2px solid ${key ? C.accent : C.line}`, background: key ? C.accentSoft : "#fff" }}>
                  <div style={{ fontWeight: 700, fontSize: 20 }}>{w.w.replace(/[.,]/g, "")}</div>
                  <div style={{ fontFamily: MONO, fontSize: 13, color: key ? C.accent : C.muted }}>{(w.s - tl.chapters[ci].start).toFixed(2)}с</div>
                </div>
              );
            })}
          </div>
        </Card>
      </Pop>
    </Stage>
  );
};

/* 04 Timeline: mini rail */
export const RailDemo: React.FC = () => {
  const t = useT();
  const ch = chapter("rail");
  const p = prog(t, wordAt("rail", ["проводит", "плавно", "walks"]), ch.end - 0.3, easeInOut);
  const nodes = ["Сценарий", "Озвучка", "Тайминги", "Рельс", "Субтитры"];

  return (
    <Stage>
      <Pop at={ch.start + 0.1} style={{ position: "absolute", left: 20, top: 0, width: 520 }}>
        <Card style={{ padding: "28px 32px", position: "relative", height: 440 }}>
          <div style={{ position: "absolute", left: 56, top: 40, width: 4.5, height: 360, background: "#DAD6CD", borderRadius: 2 }} />
          <div style={{ position: "absolute", left: 56, top: 40, width: 4.5, height: 360 * p, background: C.accent, borderRadius: 2 }} />
          {nodes.map((n, i) => {
            const y = 40 + (i / (nodes.length - 1)) * 360;
            const done = p * (nodes.length - 1) >= i - 0.02;
            return (
              <div key={i} style={{ position: "absolute", left: 47, top: y - 10, display: "flex", alignItems: "center", gap: 18 }}>
                <div style={{ width: 22, height: 22, borderRadius: 11, background: done ? C.accent : "#fff", border: `3.5px solid ${done ? "#fff" : "#C9C6BE"}`, boxShadow: done ? `0 0 0 2.5px ${C.accent}` : "none" }} />
                <span style={{ fontWeight: 700, fontSize: 22, color: done ? C.ink : C.muted }}>{n}</span>
                <span style={{ fontFamily: MONO, fontSize: 15, color: C.muted }}>{["0:00", "0:09", "0:17", "0:22", "0:26"][i]}</span>
              </div>
            );
          })}
          <div style={{ position: "absolute", left: 58, top: 40 + 360 * p, transform: "translate(-50%,-50%)" }}>
            <Avatar size={50} />
          </div>
        </Card>
      </Pop>
    </Stage>
  );
};

/* 05 Captions: font swatches and sample caption */
export const CaptionDemo: React.FC = () => {
  const t = useT();
  const ch = chapter("captions");
  const swap = prog(t, wordAt("captions", ["курсивом", "italic"]), wordAt("captions", ["курсивом", "italic"]) + 0.4);

  return (
    <Stage>
      <Pop at={ch.start + 0.1} style={{ position: "absolute", left: 15, top: 15, width: 530 }}>
        <Card style={{ padding: 28 }}>
          <div style={{ display: "flex", gap: 18, marginBottom: 28 }}>
            <div style={{ flex: 1, padding: 18, borderRadius: 16, background: "#f6f5f6", textAlign: "center" }}>
              <div style={{ fontSize: 62, fontWeight: 700 }}>Аа</div>
              <div style={{ fontSize: 15, color: C.muted, fontWeight: 600 }}>Manrope · базовый текст</div>
            </div>
            <div style={{ flex: 1, padding: 18, borderRadius: 16, background: C.accentSoft, textAlign: "center", outline: `2.5px solid ${C.accent}` }}>
              <div style={{ fontSize: 66, fontFamily: SERIF, fontStyle: "italic", color: C.accent }}>Аа</div>
              <div style={{ fontSize: 15, color: C.accent, fontWeight: 700 }}>Playfair · акценты</div>
            </div>
          </div>
          <div style={{ fontSize: 32, fontWeight: 600, textAlign: "center" }}>
            сделай это{" "}
            <span style={{
              display: "inline-block", fontFamily: swap > 0.5 ? SERIF : undefined, fontStyle: swap > 0.5 ? "italic" : "normal", fontSize: swap > 0.5 ? 38 : 32,
              padding: "2px 10px", color: swap > 0.5 ? C.accent : C.ink, background: swap > 0.5 ? C.accentSoft : "transparent", outline: `2.5px solid ${swap > 0.5 ? C.accent : "transparent"}`
            }}>
              стильно
            </span>
          </div>
        </Card>
      </Pop>
    </Stage>
  );
};

/* 06 Cards: anatomy of card */
export const Cards: React.FC = () => {
  const t = useT();
  const ch = chapter("cards");
  const calls = [["белый фон", "#FFFFFF", wordAt("cards", ["белая", "white"])], ["скругление", "радиус 20", wordAt("cards", ["скругленная", "rounded"])], ["мягкая тень", "растровый объем", wordAt("cards", ["тень", "soft"])], ["один акцент", C.accent, wordAt("cards", ["акцентный", "accent"])]] as const;

  return (
    <Stage>
      <Pop at={ch.start + 0.1} style={{ position: "absolute", left: 20, top: 10, width: 360 }}>
        <Card style={{ padding: 26, height: 250 }}>
          <div style={{ width: 62, height: 62, borderRadius: 16, background: C.accentSoft, display: "grid", placeItems: "center", marginBottom: 16 }}>
            <div style={{ width: 26, height: 26, borderRadius: 7, background: C.accent }} />
          </div>
          <div style={{ fontWeight: 800, fontSize: 28 }}>Одна идея</div>
          <div style={{ color: C.muted, fontSize: 17, marginTop: 4 }}>на карточку, на бит</div>
          <div style={{ marginTop: 20, height: 38, borderRadius: 12, background: C.accent, width: 150 }} />
        </Card>
      </Pop>
      <div style={{ position: "absolute", left: 15, top: 300, width: 530, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        {calls.map(([k, v, at]) => {
          const p = prog(t, at - 0.05, at + 0.3);
          return (
            <div key={k} style={{ opacity: p, transform: `translateY(${(1 - p) * 12}px)`, padding: "14px 16px", borderRadius: 16, background: "#fff", border: `1.5px solid ${C.line}` }}>
              <div style={{ fontWeight: 700, fontSize: 18 }}>{k}</div>
              <div style={{ fontFamily: MONO, fontSize: 15, color: C.accent, fontWeight: 600 }}>{v}</div>
            </div>
          );
        })}
      </div>
    </Stage>
  );
};

/* 07 Motion: scenes whip in */
export const Motion: React.FC = () => {
  const ch = chapter("motion");
  const beats = [ch.start + 0.1, wordAt("motion", ["вылетают", "whip"]), wordAt("motion", ["смазом", "blur"]), wordAt("motion", ["переходы", "cut"]), wordAt("motion", ["плавные", "smooth"]), ch.end];
  const labels = ["Сцена А", "Сцена Б", "Сцена В", "Сцена Г", "Сцена Д"];

  return (
    <Stage>
      {labels.map((l, i) => (
        <Whip key={i} inAt={beats[i]} outAt={beats[i + 1] - 0.05} dx={i % 2 ? -320 : 320}>
          <Card style={{ position: "absolute", left: 35, top: 30, width: 460, height: 320, padding: 30 }}>
            <div style={{ fontFamily: MONO, fontSize: 15, color: C.muted }}>{`0${i + 1} / 05`}</div>
            <div style={{ fontWeight: 800, fontSize: 46, marginTop: 70 }}>{l}</div>
            <div style={{ height: 10, borderRadius: 5, background: C.accentSoft, marginTop: 24 }}>
              <div style={{ width: `${(i + 1) * 20}%`, height: 10, borderRadius: 5, background: C.accent }} />
            </div>
          </Card>
        </Whip>
      ))}
    </Stage>
  );
};

/* 08 Sound: audio mixer */
export const Sound: React.FC = () => {
  const t = useT();
  const ch = chapter("sound");
  const ph = prog(t, ch.start, ch.end, (x) => x);
  const lane = (name: string, color: string, at: number, h: (i: number) => number) => {
    const p = prog(t, at - 0.1, at + 0.3);
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 16, opacity: 0.25 + 0.75 * p }}>
        <div style={{ width: 84, fontFamily: MONO, fontSize: 14, fontWeight: 700, color: C.muted }}>{name}</div>
        <div style={{ flex: 1, height: 52, borderRadius: 12, background: "#f4f3f4", display: "flex", alignItems: "center", gap: 2.5, padding: "0 8px", overflow: "hidden" }}>
          {Array.from({ length: 48 }, (_, i) => (
            <div key={i} style={{ width: 4.5, height: Math.max(3, 44 * h(i) * p), borderRadius: 2.5, background: color }} />
          ))}
        </div>
      </div>
    );
  };

  return (
    <Stage>
      <Pop at={ch.start + 0.1} style={{ position: "absolute", left: 10, top: 15, width: 540 }}>
        <Card style={{ padding: 24, position: "relative" }}>
          {lane("ГОЛОС", C.accent, ch.start, (i) => 0.3 + 0.7 * Math.abs(Math.sin(i * 1.3) * Math.cos(i * 0.37)))}
          {lane("МУЗЫКА", "#FFA590", wordAt("sound", ["бит", "music"]), (i) => 0.35 + 0.15 * Math.sin(i * 0.5))}
          {lane("ЭФФЕКТЫ", C.accentDark, wordAt("sound", ["свист", "whoosh"]), (i) => (i % 12 < 3 ? 0.9 - (i % 12) * 0.25 : 0.02))}
          <div style={{ position: "absolute", top: 14, bottom: 14, left: 118 + 400 * ph, width: 2.5, background: C.ink }} />
        </Card>
      </Pop>
      <Pop at={wordAt("sound", ["свист", "whoosh"])} style={{ position: "absolute", left: 290, top: 280 }}>
        <Pill active>щелчок на переходе</Pill>
      </Pop>
    </Stage>
  );
};

/* 09 Render: dark terminal */
export const Render: React.FC = () => {
  const t = useT();
  const ch = chapter("render");
  const p = prog(t, wordAt("render", ["собирает", "renders"]), wordAt("render", ["команде", "command"]) + 0.3, (x) => x);
  const frames = Math.round(p * tl.duration * tl.fps);

  return (
    <Stage>
      <Pop at={ch.start + 0.1} style={{ position: "absolute", left: 10, top: 15, width: 540 }}>
        <div style={{ background: "#16161b", borderRadius: 20, padding: 26, fontFamily: MONO, fontSize: 17, color: "#d6d6e0", boxShadow: "0 18px 44px rgba(0,0,0,.25)" }}>
          <div style={{ color: "#7f8cff" }}>$ npx remotion render Reel out/reel.mp4</div>
          <div style={{ marginTop: 18, color: "#9a9aa8" }}>Сборка проекта… готово</div>
          <div style={{ marginTop: 10 }}>Рендер {frames}/{Math.round(tl.duration * tl.fps)} кадров</div>
          <div style={{ marginTop: 14, height: 12, borderRadius: 6, background: "#2a2a33" }}>
            <div style={{ width: `${p * 100}%`, height: 12, borderRadius: 6, background: C.accent }} />
          </div>
          <div style={{ marginTop: 16, color: p >= 1 ? "#4ade80" : "transparent" }}>✓ out/reel.mp4 · 720×1280 · 30fps</div>
        </div>
      </Pop>
      <Pop at={wordAt("render", ["видео", "vertical"])} style={{ position: "absolute", left: 205, top: 290 }}>
        <div style={{ width: 140, height: 235, borderRadius: 20, border: `3.5px solid ${C.ink}`, background: "#fff", display: "grid", placeItems: "center" }}>
          <svg width="46" height="46" viewBox="0 0 24 24"><path d="M8 5 L19 12 L8 19Z" fill={C.accent} /></svg>
        </div>
      </Pop>
    </Stage>
  );
};
