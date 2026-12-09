// AUTO-GENERATED FROM design-system.json BY scripts/sync_design_system.py
export const DESIGN_SYSTEM = {
  "version": "1.0.0",
  "active_theme": "red",
  "brand": {
    "name": "ПОТОК КОНТЕНТА",
    "handle": "@your.brand",
    "telegram_bot": "@your_bot",
    "telegram_url": "t.me/your_bot"
  },
  "backgrounds": {
    "paper": {
      "bg": "#f4f2ee",
      "bg2": "#EAE7E0",
      "dot_color": "rgba(0,0,0,0.028)",
      "ink": "#111111",
      "ink2": "#2A2A2A",
      "mute": "#9A978F",
      "faint": "#C9C6BE",
      "line": "#DAD6CD",
      "card": "#FFFFFF",
      "stamp_tone": "accent"
    },
    "dark": {
      "bg": "#0e0e12",
      "dot_color": "rgba(255,255,255,0.03)",
      "ink": "#FFFFFF",
      "highlight": "#FFE600",
      "highlight_dim": "#8A7A00",
      "mute": "#BDBAA8",
      "card": "#1B1B1C",
      "stamp_tone": "yellow"
    },
    "alert": {
      "bg": "#E62A14",
      "dot_color": "rgba(0,0,0,0.045)",
      "ink": "#FFFFFF",
      "highlight": "#FFFFFF",
      "mute": "#FFFFFF",
      "stamp_tone": "yellow"
    }
  },
  "palettes": {
    "red": {
      "name": "Фирменный красный",
      "accent": "#fd3820",
      "dark": "#C92A14",
      "soft": "#FFF0EE",
      "glow": "rgba(253, 56, 32, 0.45)",
      "badge_glow": "rgba(253, 56, 32, 0.6)"
    },
    "orange": {
      "name": "Неоновый оранжевый",
      "accent": "#FF5722",
      "dark": "#D84315",
      "soft": "#FBE9E7",
      "glow": "rgba(255, 87, 34, 0.45)",
      "badge_glow": "rgba(255, 87, 34, 0.6)"
    },
    "amber": {
      "name": "Теплый янтарный",
      "accent": "#FFB800",
      "dark": "#D48800",
      "soft": "#FFF9E6",
      "glow": "rgba(255, 184, 0, 0.45)",
      "badge_glow": "rgba(255, 184, 0, 0.6)"
    },
    "green": {
      "name": "Изумрудный зеленый",
      "accent": "#05C46B",
      "dark": "#038B4B",
      "soft": "#E8FBF1",
      "glow": "rgba(5, 196, 107, 0.45)",
      "badge_glow": "rgba(5, 196, 107, 0.6)"
    },
    "cyan": {
      "name": "Киберпанк циан",
      "accent": "#00C8FF",
      "dark": "#0090B8",
      "soft": "#E5F9FF",
      "glow": "rgba(0, 200, 255, 0.45)",
      "badge_glow": "rgba(0, 200, 255, 0.6)"
    },
    "blue": {
      "name": "Электрик блю",
      "accent": "#2979FF",
      "dark": "#1565C0",
      "soft": "#EDF4FF",
      "glow": "rgba(41, 121, 255, 0.45)",
      "badge_glow": "rgba(41, 121, 255, 0.6)"
    },
    "purple": {
      "name": "Фиолетовый ультра",
      "accent": "#8B5CF6",
      "dark": "#6D28D9",
      "soft": "#F5F3FF",
      "glow": "rgba(139, 92, 246, 0.45)",
      "badge_glow": "rgba(139, 92, 246, 0.6)"
    },
    "pink": {
      "name": "Кислотный розовый",
      "accent": "#FF2E93",
      "dark": "#C2185B",
      "soft": "#FFEBF5",
      "glow": "rgba(255, 46, 147, 0.45)",
      "badge_glow": "rgba(255, 46, 147, 0.6)"
    }
  },
  "typography": {
    "sans": "Manrope",
    "serif_italic": "Bitter",
    "display": "Bebas Neue Cyrillic",
    "mono": "JetBrains Mono",
    "handwriting": "Caveat",
    "min_font_px": 34,
    "caption_font_px": 58,
    "caption_keyword_px": 70,
    "card_title_min_px": 48,
    "card_title_max_px": 140
  },
  "safe_zones": {
    "width": 1080,
    "height": 1920,
    "top_header_y": 198,
    "captions_y": 250,
    "content_top": 554,
    "content_bottom": 1480,
    "right_ui_margin": 105,
    "left_margin": 90,
    "min_gap_px": 50,
    "character_zone_tactile": {
      "x_min": 540,
      "y_min": 1320,
      "x_max": 1080,
      "y_max": 1920
    },
    "lettering_zone_tactile": {
      "x": 74,
      "y": 1495,
      "w": 460,
      "h": 185
    },
    "rail_zone_explainer": {
      "rail_x": 126,
      "stage_left": 222
    }
  },
  "lettering_defaults": {
    "font": "Caveat",
    "size_px": 58,
    "rot_deg": -4.5
  },
  "bento_grids": {
    "grid_1_hero": {
      "reff": "4.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 1,
          "h": 1,
          "aspect": "square"
        }
      ]
    },
    "grid_2_stack": {
      "reff": "3.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 1,
          "h": 0.5,
          "aspect": "wide"
        },
        {
          "x": 0,
          "y": 0.5,
          "w": 1,
          "h": 0.5,
          "aspect": "wide"
        }
      ]
    },
    "grid_2_1": {
      "reff": "8.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        },
        {
          "x": 0.5,
          "y": 0,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        },
        {
          "x": 0,
          "y": 0.5,
          "w": 1,
          "h": 0.5,
          "aspect": "wide"
        }
      ]
    },
    "grid_1_2": {
      "reff": "6.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 1,
          "h": 0.5,
          "aspect": "wide"
        },
        {
          "x": 0,
          "y": 0.5,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        },
        {
          "x": 0.5,
          "y": 0.5,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        }
      ]
    },
    "grid_2x2": {
      "reff": "5.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        },
        {
          "x": 0.5,
          "y": 0,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        },
        {
          "x": 0,
          "y": 0.5,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        },
        {
          "x": 0.5,
          "y": 0.5,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        }
      ]
    },
    "grid_1_3": {
      "reff": "2.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 1,
          "h": 0.5,
          "aspect": "wide"
        },
        {
          "x": 0,
          "y": 0.5,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.3333,
          "y": 0.5,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.6667,
          "y": 0.5,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        }
      ]
    },
    "grid_3_1": {
      "reff": "7.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.3333,
          "y": 0,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.6667,
          "y": 0,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0,
          "y": 0.5,
          "w": 1,
          "h": 0.5,
          "aspect": "wide"
        }
      ]
    },
    "grid_6": {
      "reff": "1.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.3333,
          "y": 0,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.6667,
          "y": 0,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0,
          "y": 0.5,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.3333,
          "y": 0.5,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.6667,
          "y": 0.5,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        }
      ]
    }
  },
  "card_defaults": {
    "full_width": 890,
    "grid_2x2_width": 425,
    "radius": 16,
    "halftone_offset": 18,
    "sticker_card_bg": "#FFFFFF",
    "sticker_card_padding": 6,
    "sticker_card_radius": 16,
    "sticker_card_border": "0px solid #111111",
    "border_width": 0,
    "border_color": "#111111",
    "shadow_style": "halftone",
    "card_surface": "solid",
    "badge_style": "solid",
    "badge_radius": 16,
    "gap": 24,
    "auto_badges": true,
    "auto_highlight": true,
    "hand_lettering": true,
    "shadow_glow_opacity": 0.45
  },
  "arrow_defaults": {
    "stroke_width": 5.5,
    "head_length": 18,
    "head_angle_deg": 32,
    "curvature": 0.22,
    "draw_frames": 12,
    "colors": {
      "accent": "{accent}",
      "yellow": "#FFE600",
      "dark": "#111116",
      "white": "#FFFFFF",
      "green": "#05C46B"
    }
  },
  "motion_dynamics": {
    "fps": 30,
    "idle_amp": 3.5,
    "idle_speed": 0.04,
    "min_visual_event_sec": 1,
    "allowed_card_counts": [
      1,
      2,
      3,
      4,
      6
    ],
    "forbid_consecutive_same_layout": true,
    "lead_in_silence_sec": 0.4,
    "target_lufs": -14
  },
  "gif_prompt_profile": {
    "form_factor": "2D flat animated illustration, infographic, data chart, stylized logo, UI mockup, or stylized photo redrawn in our comic print aesthetic, matching the target bento cell aspect ratio ({aspect_instruction}). Centered bold composition filling 85-92% of the frame with NO cluttered room scenery or moody studio lighting",
    "content_varieties": [
      "dynamic_mascot_or_object",
      "infographic_or_data_chart",
      "ui_screen_mockup_or_terminal",
      "stylized_logo_or_emblem",
      "comic_stylized_photo_cutout",
      "bold_stat_or_badge_with_cyrillic_text"
    ],
    "style_profiles": {
      "illustration": {
        "label": "2D Retro-Comic Risograph Illustration",
        "art_style": "Bold 2D retro comic book and vintage Risograph ink illustration (flat hand-inked mascot/icon art): thick confident black ink outlines, flat solid 2D cel colors, subtle halftone dots inside shadows",
        "form_factor": "2D flat animated illustration or mascot character, matching the target bento cell aspect ratio ({aspect_instruction}). Centered bold composition filling 85-92% of the frame with NO cluttered room scenery or moody studio lighting",
        "animation_rule": "Generate a crisp looping animated GIF file in the exact requested aspect ratio with energetic character/object pop, toss or gesture motion on the static solid background."
      },
      "ui": {
        "label": "Authentic Software / Terminal / ChatGPT UI Mockup",
        "art_style": "Authentic, pixel-perfect, realistic software UI screenshot / application mockup. Real modern digital product interface (such as authentic macOS Terminal window with dark theme, or official OpenAI ChatGPT web application chat UI with clean dark theme). Sharp vector typography, real monospace code font (JetBrains Mono / SF Mono), authentic window controls (native title bar, close/minimize/zoom dots), real prompt bar, message bubbles with clean borders. Absolutely NOT a cartoon, NOT a drawing, NOT hand-drawn comic art, NO wobbly ink lines",
        "form_factor": "Crisp realistic application UI window mockup or web interface card ({aspect_instruction}). High-contrast readable authentic UI elements filling 90-96% of the frame on solid background",
        "palette_rule": "Authentic modern software dark mode interface: deep slate/graphite window (#18181B / #1E1E24 / #0D0D11), crisp light text (#ECECEC, #A1A1AA), authentic syntax highlighting (orange, cyan, green, yellow), and subtle brand accent {accent} on active buttons or badges",
        "animation_rule": "Generate a crisp looping animated GIF file with smooth realistic UI interaction: authentic character-by-character code/prompt typing, blinking vertical cursor line, or smooth streaming AI response generation.",
        "negative_rules": "FORBIDDEN: cartoon style, comic book style, hand-drawn wobbly lines, mascot, illustration, caricature, blurry textures, Pixar 3D, emojis, childish drawings."
      },
      "photo": {
        "label": "Photographic Hardware / Person / Tech Cutout",
        "art_style": "Authentic high-contrast photographic cutout of real hardware, microchip, server, or person on solid background: genuine photographic textures, crisp micro-details, studio lighting, with subtle vintage halftone dot screen print texture around edges. Professional product photography aesthetic, NOT a cartoon drawing",
        "form_factor": "Clean high-resolution photographic cutout collage of the subject (person, tech hardware, chip, smartphone or real object) filling 85-92% of the frame on pure solid background ({aspect_instruction})",
        "palette_rule": "Realistic photographic tones with subtle brand ink accent {accent} on highlights or background halftone bursts",
        "animation_rule": "Generate a crisp looping animated GIF file with subtle dynamic motion: gentle 2.5D parallax floating, smooth breathing scale, pulsing graphic highlight rings or floating accent icons around the subject.",
        "negative_rules": "FORBIDDEN: cartoon drawing, comic drawing, hand-drawn wobbly ink, childish caricature, Pixar 3D, emojis."
      }
    },
    "aspect_prompts": {
      "wide": "WIDE HORIZONTAL LANDSCAPE 16:9 composition (approx 560x315, much wider than tall, NOT square)",
      "portrait": "VERTICAL PORTRAIT 3:4 composition (approx 330x440, taller than wide)",
      "square": "SQUARE 1:1 composition (approx 420x420)"
    },
    "bg_prompts": {
      "white": "Background color MUST be 100% pure flat solid {card} edge-to-edge (no gradients, no vignette, no extra outer borders)",
      "dark": "Background color MUST be 100% pure flat solid {card} edge-to-edge (no white outer borders, no vignette, no gradients; subject strictly in {ink}, {accent}, {highlight})",
      "red": "Background color MUST be 100% pure flat solid {card} edge-to-edge (no white outer borders, no vignette, no gradients; subject strictly in {ink}, {accent}, {highlight})"
    },
    "art_style": "Bold 2D retro comic book and vintage Risograph ink illustration (flat hand-inked mascot/icon art): thick confident outlines in {ink}, flat solid 2D cel colors strictly in {accent}, {accent_dark} and {highlight}, subtle halftone dots inside shadows",
    "palette_rule": "Strictly flat brand studio colors matched to active theme: surface {card}, main ink {ink}, primary accent {accent} ({accent_name}), deep accent {dark}, secondary highlight {highlight}. Do NOT invent foreign neon or unrelated colors",
    "background_rule": "Isolated clean flat solid background matching exact card color {card} edge-to-edge.",
    "animation_rule": "Generate a crisp looping animated GIF file in the exact requested aspect ratio with energetic motion on the static solid background.",
    "cyrillic_rule": "CRITICAL TEXT REQUIREMENT: Render ONLY this exact Russian Cyrillic uppercase text cleanly and legibly: {text_quoted}. Absolutely NO English words, NO Latin letters, NO typos.",
    "no_text_rule": "ABSOLUTELY NO text, NO letters, NO numbers, NO labels anywhere inside the artwork.",
    "negative_rules": "FORBIDDEN: 3D render, Pixar/Blender look, glowing neon lights, blurry edges, Latin alphabet, emojis."
  },
  "background_style": {
    "pattern": "grid",
    "pattern_size": 36,
    "grain_opacity": 0.5,
    "vignette_opacity": 0.42,
    "outro_glow_opacity": 0.08,
    "white_glow_center": "50% 44%",
    "white_glow_radius": "68%",
    "dark_white_glow_opacity": 0.28,
    "alert_white_glow_opacity": 0.28,
    "pattern_opacity": 0.1
  },
  "caption_style": {
    "font_size": 58,
    "keyword_style": "italic_accent",
    "keyword_font": "Bitter",
    "dark_keyword_color": "#FFE600"
  },
  "character_defaults": {
    "use_placeholder": false,
    "enabled": true
  },
  "production": {
    "gif_count": 8,
    "music_percent": 22,
    "music": "",
    "music_name": "",
    "music_tracks": []
  },
  "cta": {
    "profile_mode": "link_input",
    "confetti": true
  },
  "default_template": "tactile",
  "style_preset": "tactile-signature",
  "visual_style_preset": "risograph",
  "animation_preferences": {
    "backgrounds": [
      "paper",
      "dark",
      "red"
    ],
    "transition": "animated",
    "arrows": true,
    "stamps": true,
    "icons": true,
    "clicks": true,
    "style": "illustration",
    "media_mode": "gif",
    "style_mix": "mix",
    "allowed": [
      "character",
      "text",
      "diagrams",
      "objects",
      "interfaces",
      "arrows",
      "charts",
      "icons",
      "photo"
    ]
  }
} as const;
if (typeof document !== "undefined") { const style = document.createElement("style"); style.textContent = "[style*=\"font-family: Manrope\"] { font-family: \"ManropeLocal\", sans-serif !important; font-weight: 800; }\nspan[style*=\"white-space: nowrap\"][style*=\"outline:\"] { font-family: \"BitterItalicLocal\" !important; font-weight: 800; font-style: italic; }"; document.head.appendChild(style); }
export const PALETTES = DESIGN_SYSTEM.palettes;
export const ACTIVE_THEME: keyof typeof PALETTES = "red" as keyof typeof PALETTES;
export const CUSTOM_ACCENT_HEX = "";
