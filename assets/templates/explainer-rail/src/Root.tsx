import React from "react";
import { Composition } from "remotion";
import { Reel, ReelProps } from "./Reel";
import tl from "./timeline.json";

export const Root: React.FC = () => {
  const durationInFrames = Math.round(tl.duration * tl.fps);
  const resolveMeta = ({ props }: { props: ReelProps }) => {
    const plat = props?.platform || "instagram";
    const ov = (tl as any).platform_cta?.[plat];
    const dur = ov?.duration || tl.duration;
    return { durationInFrames: Math.round(dur * tl.fps) };
  };

  return (
    <>
      {/* Default: Instagram */}
      <Composition
        id="Reel"
        component={Reel}
        width={1080}
        height={1920}
        fps={tl.fps}
        durationInFrames={durationInFrames}
        calculateMetadata={resolveMeta}
        defaultProps={{ platform: "instagram" as const }}
      />
      {/* Explicit: Instagram */}
      <Composition
        id="Reel-Instagram"
        component={Reel}
        width={1080}
        height={1920}
        fps={tl.fps}
        durationInFrames={durationInFrames}
        calculateMetadata={resolveMeta}
        defaultProps={{ platform: "instagram" as const }}
      />
      {/* Explicit: YouTube Shorts */}
      <Composition
        id="Reel-YouTube"
        component={Reel}
        width={1080}
        height={1920}
        fps={tl.fps}
        durationInFrames={durationInFrames}
        calculateMetadata={resolveMeta}
        defaultProps={{ platform: "youtube" as const }}
      />
      {/* Explicit: TikTok */}
      <Composition
        id="Reel-TikTok"
        component={Reel}
        width={1080}
        height={1920}
        fps={tl.fps}
        durationInFrames={durationInFrames}
        calculateMetadata={resolveMeta}
        defaultProps={{ platform: "tiktok" as const }}
      />
      {/* Explicit: Other (YouTube Shorts & TikTok universal) */}
      <Composition
        id="Reel-Other"
        component={Reel}
        width={1080}
        height={1920}
        fps={tl.fps}
        durationInFrames={durationInFrames}
        calculateMetadata={resolveMeta}
        defaultProps={{ platform: "other" as const }}
      />
      {/* Explicit: Clean (без призыва к действию / без CTA) */}
      <Composition
        id="Reel-Clean"
        component={Reel}
        width={1080}
        height={1920}
        fps={tl.fps}
        durationInFrames={durationInFrames}
        calculateMetadata={resolveMeta}
        defaultProps={{ platform: "clean" as const }}
      />
    </>
  );
};
