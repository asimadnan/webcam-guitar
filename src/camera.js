const CAMERA_ERRORS = {
  NotAllowedError: 'The camera is blocked. Allow it for this page in your browser, then try again.',
  NotFoundError: 'No camera was found. Plug one in, then try again.',
  NotReadableError: 'The camera is being used by another app. Close that app, then try again.',
};

// Asks for the camera and plays it in `video`. Errors carry a message for the user.
export async function openCamera(video, onStop) {
  if (!navigator.mediaDevices) {
    throw new Error('This page needs to be opened at localhost or over https to use the camera.');
  }
  const stream = await navigator.mediaDevices
    .getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 }, facingMode: 'user' },
    })
    .catch((error) => {
      throw new Error(CAMERA_ERRORS[error.name] ?? 'The camera could not be started. Try again.', { cause: error });
    });
  stream.getVideoTracks()[0].addEventListener('ended', onStop);
  video.srcObject = stream;
  await video.play();
  return stream;
}
