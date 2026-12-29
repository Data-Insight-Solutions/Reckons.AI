/**
 * The picture a 3D model is made from shows ONE whole object on a plain background; anything else in the frame
 * becomes part of the mesh. Used by the Reckoning's 3D model goal and by `npm run gen:mesh -- --title=`.
 */
export const modelPicturePrompt = (what: string): string =>
  `${what.trim().replace(/[.\s]+$/, '')}. Single complete object, centred, entire object in frame with margin, three-quarter view, plain light grey seamless background, soft even studio light, no cast shadow, no text, sharp focus, highly detailed game asset.`;

/**
 * A person or character. A held weapon, a cape or a crossed arm merges with the body in the mesh, and a hidden face
 * comes out blank, so the figure stands in the neutral pose that riggers use, with nothing in the hands.
 */
export const figurePicturePrompt = (what: string): string =>
  `${what.trim().replace(/[.\s]+$/, '')}. Full body character reference, standing upright, both arms held straight and away from the body, open empty hands with separate fingers, legs apart, clear face with open eyes, facing the camera, front view, nothing in the hands, no cape, plain white background, even studio light, no text, sharp focus, 3D game character.`;
