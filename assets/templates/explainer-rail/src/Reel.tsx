import React from "react";
import { AbsoluteFill, Audio, staticFile } from "remotion";
import tl from "./timeline.json";
import { SECTION, SURFACE, BRAND, DESIGN_SYSTEM } from "./theme";
import { useT, prog, easeInOut, MBlur } from "./lib";
import { Background } from "./components/Background";
import { Rail } from "./components/Rail";
import { Captions } from "./components/Captions";
import { Watermark } from "./components/Watermark";
import { Hook } from "./scenes/Hook";
import { Recap } from "./scenes/Recap";
import { Outro, OutroPlatform } from "./scenes/Outro";
import { DynamicRailScene, DynamicChapter } from "./scenes/DynamicRailScene";
import * as S from "./scenes/RailScenes";

const SCENES: Record<string, React.FC> = {
  ScriptDoc: S.ScriptDoc, Voice: S.Voice, Timings: S.Timings, Rail: S.RailDemo,
  CaptionDemo: S.CaptionDemo, Cards: S.Cards, Motion: S.Motion, Sound: S.Sound, Render: S.Render,
};

const isDynamicMode = (tl as any).mode === "dynamic";
const configuredOutro = tl.chapters.find((c) => c.scene === "Outro" || c.id === "cta");
const baseOutro = configuredOutro || (isDynamicMode ? { id: "", start: tl.duration + 1 } : tl.chapters[tl.chapters.length - 1]);

const TRANS = 0.42;

const scrollAt = (t: number, railChs: Array<{ start: number }>, recap: { start: number }) => {
  const animPrefs = (DESIGN_SYSTEM as any)?.animation_preferences || {};
  const showBrand = animPrefs.show_brand !== false;
  const hardCut = animPrefs.transition === "cut" || (tl as { background_transition?: string }).background_transition === "cut";
  if (hardCut) return railChs.slice(1).filter((c) => t >= c.start).length + Number(t >= recap.start);
  let s = 0;
  railChs.slice(1).forEach((c) => (s += prog(t, c.start - 0.12, c.start - 0.12 + TRANS, easeInOut)));
  s += prog(t, recap.start - 0.12, recap.start - 0.12 + TRANS, easeInOut);
  return s;
};

export interface ReelProps {
  platform?: OutroPlatform;
}

export const Reel: React.FC<ReelProps> = ({ platform = "instagram" }) => {
  const t = useT();
  const ov = platform !== "instagram" ? (tl as any).platform_cta?.[platform] : null;
  const outro = ov?.disable_outro
    ? { id: "", start: (ov.duration || tl.duration) + 1 }
    : ov?.append_outro
      ? { id: "cta", scene: "Outro", start: ov.outro_start, end: ov.duration, bg: ov.outro_bg || "paper" }
      : baseOutro;
  const recap = isDynamicMode ? outro : (tl.chapters.find((c) => c.scene === "Recap") || outro);
  const railChs = tl.chapters.filter((c) => (isDynamicMode ? (c.id !== outro.id && c.scene !== "Outro" && c.id !== "cta") : Boolean(SCENES[c.scene])));

  const scroll = scrollAt(t, railChs, recap);
  const animPrefs = (DESIGN_SYSTEM as any)?.animation_preferences || {};
  const showBrand = animPrefs.show_brand !== false;
  const hardCut = animPrefs.transition === "cut" || (tl as { background_transition?: string }).background_transition === "cut";
  const speed = hardCut ? 0 : Math.abs(scroll - scrollAt(t - 1 / tl.fps, railChs, recap)) * 30 * 0.25;
  const firstRailStart = railChs[0]?.start ?? 0;
  const railIn = isDynamicMode ? prog(t, 0, 0.25) : prog(t, firstRailStart - 0.15, firstRailStart + 0.3);
  const railOut = 1 - prog(t, recap.start - 0.1, recap.start + 0.25);
  const talkingWords = ((platform !== "instagram" && (tl as any).platform_cta?.[platform]?.words) || tl.words) as Array<{ s: number }>;
  const talking = talkingWords.some((w) => t >= w.s && t < w.s + 0.25);

  const currCh = tl.chapters.find((c) => t >= c.start && t < c.end) || (outro && t >= outro.start ? outro : undefined);
  const forcedPreviewBg = typeof window !== "undefined" ? (window as any).releaseStyle?.preview_background : undefined;
  const isOutroCh = Boolean(outro && currCh && ((currCh as any).id === outro.id || (currCh as any).scene === "Outro"));
  const rawBg = (!forcedPreviewBg && isOutroCh && SURFACE.cta.bg) ? SURFACE.cta.bg : ((currCh as any)?.bg || "paper");
  const bgMode = rawBg === "red" ? "alert" : rawBg;
  const audioSrc = ov?.audio_file || (tl as any).audio_file || "soundtrack.wav";

  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <div style={{ width: 720, height: 1280, transform: "scale(1.5)", transformOrigin: "top left", position: "relative", overflow: "hidden" }}>
        <Background scrollY={scroll * SECTION} mode={bgMode} />
        {!isDynamicMode && t < firstRailStart + 0.5 && (
          <AbsoluteFill style={{ opacity: 1 - railIn }}><Hook /></AbsoluteFill>
        )}
        {t >= firstRailStart - 0.2 && t < recap.start + 0.5 && (
          <>
            <Rail labels={railChs.map((c) => c.label)} scroll={scroll} speed={speed} opacity={railIn * railOut} talking={talking} platform={platform} />
            {railChs.map((c, i) => {
              const off = i - scroll;
              if (Math.abs(off) >= 0.999) return null;
              const Scene = SCENES[c.scene];
              return (
                <MBlur key={c.id} y={Math.min(24, speed * 22)} style={{ position: "absolute", inset: 0, transform: `translateY(${off * SECTION}px)`, opacity: railIn * railOut }}>
                  {Scene ? <Scene /> : <DynamicRailScene chapter={c as unknown as DynamicChapter} />}
                </MBlur>
              );
            })}
          </>
        )}
        {!isDynamicMode && t >= recap.start - 0.2 && t < outro.start + 0.5 && <Recap />}
        {t >= outro.start - 0.3 && <Outro platform={platform} />}
        {t < outro.start && showBrand && <Watermark handle={(tl as any).handle || BRAND.handle || BRAND.name} opacity={railIn * railOut} light={bgMode === "dark" || bgMode === "alert"} bgMode={bgMode as "paper" | "dark" | "alert"} />}
        <Captions platform={platform} />
        {Boolean(audioSrc) && <Audio src={staticFile(audioSrc)} />}
      </div>
    </AbsoluteFill>
  );
};
