# Video prompt guide (alibaba/happywan, alibaba/happywan-prime and meta/muse-video-2 on OpenRouter)

Write prompts in **English** (the model follows English best; keep quoted dialogue in the language the user wants spoken).
Always turn the user's short idea into a full, concrete prompt that a film crew could shoot. Never invent references that were not given.

## Direct it like a shoot (what separates a film from an "AI video")
The model fills every gap with its average: glossy skin, golden light, blurred background, a camera gliding forward, slow motion.
Close those gaps with decisions, not with praise.
- **Light has a source.** Name the lamp, window or sun, its side and height, how hard it is, and what stays dark:
  `one bare bulb behind him, hard, his face mostly in shadow`. Leave some of the frame dark or overexposed when the place would be.
- **The camera is somewhere, for a reason.** Give position, height, lens and what is in focus: `tripod at table height across the room, 28mm,
  the whole kitchen in focus`. A locked-off camera is a normal choice. If it moves, say what it follows and where it stops. One move per shot.
- **Bodies have weight.** Describe effort and small failures: the drawer sticks, he shifts his weight, she misses the first step, the bag pulls
  her shoulder down. Feet touch the ground, cloth and objects react after the body.
- **Gesture, not emotion.** Never `he looks sad`. Write what he does: `he folds the letter twice and leaves his hand on it`. Keep acting small.
- **Used places, real people.** One or two specific marks of use (a chipped mug, a sweat mark, tape on the chair leg), skin with pores and
  uneven tone, hair out of place. Not everything centred, clean or symmetrical.
- **Regular speed.** Write `Regular speed, no slow motion.` unless slow motion is the point of the shot.
- **One recipe per film, not one recipe for all films.** Choose lens range, camera behaviour, light and palette from *this* story and repeat them
  in every shot. Two different stories must not end up with the same look.
- **Empty words to drop:** cinematic, photorealistic, hyper-realistic, epic, stunning, masterpiece, 8k, high quality. **Defaults to avoid unless the
  user asked or the scene needs them:** teal-orange, golden hour, rim light, shallow depth of field, slow push in, orbit, lens flare.
- **Animation** follows the same rules in its own medium: name the technique and material (`stop-motion, felt puppets, visible fingerprints in the
  clay, animated on twos`) instead of a studio's name.
- If the user asked for one of these looks, keep it. The user's intent always wins over this list.

## Formula (skip parts you don't need, keep this order)
1. **Overall line** – one sentence: what this is and how it is filmed. e.g. `Night thriller shot from inside parked cars, long lens, sodium street light only.`
2. **Reference citations** – name the role of each reference, numbered per type in upload order:
   `The woman in Image 1 ... in the apartment from Image 2 ... moving like the dancer in Video 1 ... Voice timbre reference Audio 1.`
   With a single reference you may say "the reference image/video/audio". The same reference can be cited for several roles.
3. **Shots with timing** – for clips over ~5 s, split into shots of 2–5 s that cover the full duration with no gaps:
   `Shot 1 [0-3s] Wide establishing shot ...` / `Shot 2 [3-7s] Medium shot, camera pushes in ...`
   Each shot: camera position and lens + subject + action with weight + what the light does. Vary shot size and angle between shots. Use "One continuous shot" (first line) for a single take.
   Transitions: end a shot with "hard cut" or "dissolve".
4. **Dialogue** – `The detective says: "We're out of time."` Add "Lip sync" when someone speaks. If nobody speaks, write `No dialogue.`
5. **Sound** – concrete SFX and music: `SFX: rain on metal roof, distant thunder.` `Music: low cello drone.` or `No background music.`
   (Only when audio output is on.)
6. **Style & light** – the film's own recipe: `Live action. Muted greens and brown, only practical lamps, deep blacks, faces never fully lit.`
   Do not ask for film grain: the app adds it in the edit, and generated grain smears.
7. **Negative line** – only real risks, grouped: `Avoid: subtitles, watermarks, extra fingers, face distortion, sudden camera shake.`

## Rules that make videos come out right
- Describe **visible actions** ("rain splashes off her boots"), not abstract ideas. Visible actions also drive matching sound.
- Camera vocabulary: static/locked off, push in, pull out, pan left/right, tilt up/down, orbit, tracking/follow, handheld, crane up, dolly zoom, FPV.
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
A cat's first moonwalk, filmed like old mission footage: fixed camera on a lander leg, then a helmet camera.
Shot 1 [0-4s] Locked-off wide, 24mm, knee height, everything in focus: a ginger cat in a scuffed white spacesuit hops off a ladder, lands front paws first, overbalances and skids sideways. Dust shoots out in flat arcs and drops straight back down. A boot-sized scratch on the ladder rail. Hard cut.
Shot 2 [4-8s] Close, wide lens fixed inside the helmet, slightly off-centre: the cat's breath fogs the lower glass; it stops, ears back, then presses its nose to the visor and leaves a wet mark. The horizon tilts as it shifts its weight.
No dialogue. SFX: breathing inside the helmet, suit fabric creaking, a dull thud through the body on landing. No music.
Live action. One hard sun low from the left, black sky, shadows with no detail, grey dust and faded white only. Regular speed, no slow motion.
Avoid: text, watermarks, distorted paws, extra limbs.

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
