import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

const MODEL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export const BONES = HandLandmarker.HAND_CONNECTIONS.map(({ start, end }) => [start, end]);

export async function createTracker() {
  const files = await FilesetResolver.forVisionTasks(`${import.meta.env.BASE_URL}mediapipe`);
  const create = (delegate) =>
    HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.4,
    });
  let landmarker;
  try {
    landmarker = await create('GPU');
  } catch (error) {
    console.warn('No GPU hand tracking, using the slower CPU version.', error);
    landmarker = await create('CPU');
  }

  // Returns hands as 21 points each, mirrored, in units of the frame height.
  return (video, t) => {
    const aspect = video.videoWidth / video.videoHeight;
    const { landmarks } = landmarker.detectForVideo(video, t);
    return landmarks.map((hand) => hand.map((p) => ({ x: (1 - p.x) * aspect, y: p.y, z: p.z * aspect })));
  };
}
