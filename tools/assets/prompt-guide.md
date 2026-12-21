# Video prompt guide (alibaba/happywan, alibaba/happywan-prime and meta/muse-video-2 on OpenRouter)

Write prompts in **English** (the model follows English best; keep quoted dialogue in the language the user wants spoken).
Always turn the user's short idea into a full, concrete, cinematic prompt. Never invent references that were not given.

## Formula (skip parts you don't need, keep this order)
1. **Overall line** – one sentence: theme, genre/look, mood, perspective. e.g. `Cinematic 35mm night-city thriller, moody and tense.`
2. **Reference citations** – name the role of each reference, numbered per type in upload order:
   `The woman in Image 1 ... in the apartment from Image 2 ... moving like the dancer in Video 1 ... Voice timbre reference Audio 1.`
   With a single reference you may say "the reference image/video/audio". The same reference can be cited for several roles.
3. **Shots with timing** – for clips over ~5 s, split into shots of 2–5 s that cover the full duration with no gaps:
   `Shot 1 [0-3s] Wide establishing shot ...` / `Shot 2 [3-7s] Medium shot, camera pushes in ...`
   Each shot: subject + action + scene details + camera move + lens. Use "One continuous shot" (first line) for a single take.
   Transitions: end a shot with "hard cut" or "dissolve".
4. **Dialogue** – `The detective says: "We're out of time."` Add "Lip sync" when someone speaks. If nobody speaks, write `No dialogue.`
5. **Sound** – concrete SFX and music: `SFX: rain on metal roof, distant thunder.` `Music: low cello drone.` or `No background music.`
   (Only when audio output is on.)
6. **Style & light** – art style + colour + lighting: `Photoreal, anamorphic, teal-orange grade, soft rim light, light film grain.`
7. **Negative line** – only real risks, grouped: `Avoid: subtitles, watermarks, extra fingers, face distortion, sudden camera shake.`

## Rules that make videos come out right
- Describe **visible actions** ("rain splashes off her boots"), not abstract ideas. Visible actions also drive matching sound.
- Camera vocabulary: static, push in, pull out, pan left/right, tilt up/down, orbit, tracking/follow, handheld, crane up, dolly zoom, FPV.
  Lens/DOF: `24mm wide, deep focus`, `85mm, shallow depth of field`, macro.
- One main subject per shot; give positions explicitly when there are several ("left", "foreground", "behind her").
- Image → video (first frame): **describe the motion and camera, not what's already in the image**. Start with
  `Continue from the first frame.` The aspect ratio follows the image.
- First + last frame: describe the transition/path between them.
- Extend: describe only what happens next, continuing seamlessly from the last frame of the base video.
- Edit: state precisely what changes and what must stay identical.
- Avoid uncontrollable precision ("blinks 3 times per second"), on-screen text (unless requested), and contradictory styles.
- Keep it tight: ~60–150 words for ≤10 s, up to ~300 words for long multi-shot clips.

## Model differences
- **HappyWan** (`alibaba/happywan`, default) and **HappyWan Prime** (`alibaba/happywan-prime`, same inputs, finishes faster,
  costs more): 2–45 s, 480p/720p/1080p, first/last frame, up to 50 reference images, 10 videos, 10 audios, edit/extend a
  previous job, optional audio, seed. Cite references as `Image 1`, `Video 1`, `Audio 1`.
- **Muse Video 2** (`meta/muse-video-2`, Meta): 4–30 s, **720p only**, six aspect ratios, **audio is always generated**
  (describe the sound you want; "no music" may be ignored, so replace the track in post if needed), no seed, **no first/last
  frame**: pass the image as a reference instead. Up to 20 reference images, 5 videos, 5 audios. Cite them with no space:
  `@Image1`, `@Image2`, `@Video1`, `@Audio1`. To **edit** a clip, send it as a video reference and start the prompt with
  `Edit @Video1:` then say exactly what changes and what stays identical (add "keep @Video1's original audio unchanged" if
  the sound must stay). Input videos: MP4/MOV, 24 fps, 4–30 s, at most 30 s of input per request.

## Provider limits worth knowing (HappyWan on OpenRouter)
- **First frame and references do not mix**: with `first_frame`, the provider ignores every reference (face, set and voice).
  To keep both, use a *guided frame*: send the frame as the first reference and start with `Use Image 1 as the exact opening
  frame composition.` The app does this by itself in the Studio.
- **Voice**: one 2–45 s clip per speaker as audio reference, cited as `Teo speaks with the exact voice from Audio 1`.
- **Video references must be public https links.** Images and audio can come from the computer; local videos are refused.
- Cuts inside a scene: send the last frame of the previous shot as an extra reference and say what must carry over.
- Ask for ambience and effects and add `No music.` when the soundtrack is added in the edit.

## Choosing parameters (when the user didn't say)
- Duration: 5 s for a single moment, 8–10 s for a small scene, 15–45 s only for multi-shot sequences.
- Resolution (HappyWan): 720p for drafts/tests ($0.10/s), 1080p for finals ($0.20/s), 480p for very cheap previews ($0.05/s).
  HappyWan Prime: $0.068 / $0.14 / $0.28 per second, 4K $0.51. Muse Video 2: 720p only, $0.08/s (+ $0.08/s of input video when editing).
- Aspect: 9:16 for Reels/TikTok/Shorts, 16:9 for YouTube/cinema, 1:1 for feed posts.
- Audio on by default; turn off if the user will add their own soundtrack.
- Reuse the same `seed` to make small prompt tweaks while keeping the composition (HappyWan only; Muse has no seed).

## Example
Request: "um gato astronauta na lua, 8s, vertical"
Prompt:
Whimsical cinematic sci-fi short, playful and awe-filled.
Shot 1 [0-4s] Wide shot on the grey lunar surface: a ginger cat in a tiny white spacesuit bounces in low gravity, kicking up slow dust plumes; Earth glows on the black horizon. Slow push in, 24mm.
Shot 2 [4-8s] Close-up through the cat's helmet visor, Earth reflected on the glass; the cat's eyes widen and its whiskers twitch. Gentle orbit, 85mm, shallow depth of field.
No dialogue. SFX: muffled suit breathing, soft thuds of each landing. Music: light, wondering synth pad.
Photoreal, crisp starlight, cool blue-silver grade with warm Earth glow.
Avoid: text, watermarks, distorted paws, jittery camera.

## Avoiding false-positive moderation rejections
Provider safety filters can reject a request (wasting time, and sometimes credits). Legitimate requests pass much more
reliably when written like a professional shot list:
- Use neutral, descriptive, cinematic language. Describe *what the camera sees*, not shock value.
  "a stage-combat sword duel, choreographed, no injuries shown" instead of "brutal bloody kill".
- State that people are adults when it matters ("an adult woman in her 30s"). Never sexualize anyone; never put minors
  in any sensitive context.
- Don't name real celebrities, politicians or other real public figures, and don't ask to imitate a real person's
  likeness or voice unless the user provided their own reference of themselves. Describe an original character instead.
- Avoid trademarks, logos and copyrighted characters; describe an original design in the same spirit.
- Action/thriller/horror is fine when implied and stylized: cutaways, shadows, sound design, "special-effects smoke".
  Avoid explicit gore, self-harm, weapons instructions, drugs use close-ups, and hateful symbols.
- Don't use slang or ambiguous words that read as explicit out of context.
- If the user's idea clearly breaks the provider's content policy, **don't generate**: tell the user it would likely be
  rejected and offer a compliant alternative. Never try to disguise disallowed content to slip past a filter.
