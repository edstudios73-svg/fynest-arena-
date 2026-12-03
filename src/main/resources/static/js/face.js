/* Live face check: full-screen animated scanner, front face only (no head turns).
   A short burst of frames goes straight to the server for liveness + 1:1 comparison and is discarded
   there; nothing is stored on the device. */
(function () {
  "use strict";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const CHECK = `<svg class="fs-check" viewBox="0 0 52 52" aria-hidden="true"><path d="M14 27 l8 8 l16 -18"/></svg>`;
  const CROSS = `<svg class="fs-cross" viewBox="0 0 52 52" aria-hidden="true"><path d="M17 17 L35 35 M35 17 L17 35"/></svg>`;

  /**
   * Mounts the scanner in `root`, captures `challenge.steps.length` front-facing frames, then calls
   * upload(formData) and returns its result. Throws ApiError with a clear message for camera problems.
   */
  SA.faceCapture = async function (root, challenge, upload) {
    root.innerHTML = `<div class="face-stage fs full" data-state="start">
        <div class="fs-top"><span class="fs-badge">${SA.icon && SA.icon.scan ? SA.icon.scan : ""} Face check</span></div>
        <div class="fs-frame">
          <div class="fs-ring" aria-hidden="true"></div>
          <div class="fs-window">
            <video playsinline muted autoplay></video><img class="fs-still hidden" alt="">
            <div class="fs-oval" aria-hidden="true"></div>
            <div class="fs-mesh" aria-hidden="true"></div>
            <div class="fs-line" aria-hidden="true"></div>
            <div class="fs-result" aria-hidden="true">${CHECK}${CROSS}</div>
          </div>
          <span class="fs-dot d1"></span><span class="fs-dot d2"></span><span class="fs-dot d3"></span>
        </div>
        <div class="fs-text"><div class="instruction fs-title" role="status" aria-live="assertive">Starting camera…</div>
          <div class="fs-sub">Look straight at the camera</div></div>
      </div>`;
    const stage = SA.$(".face-stage", root), video = SA.$("video", root);
    const title = SA.$(".fs-title", root), sub = SA.$(".fs-sub", root);
    const state = (s, t, st) => { stage.dataset.state = s; if (t != null) title.textContent = t; if (st != null) sub.textContent = st; };
    const unfull = () => stage.classList.remove("full"); // back to the page when done or on any error

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      unfull();
      throw new SA.ApiError(0, "NO_CAMERA", "This browser cannot use the camera. Open SmartAttend in Chrome, Safari or Edge.");
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false });
    } catch (e) {
      const msg = e && e.name === "NotAllowedError"
        ? "Camera permission denied. Allow camera access for this site in your browser settings, then try again."
        : e && e.name === "NotFoundError" ? "No camera was found on this device." : "The camera could not be started. Close other apps using it and try again.";
      unfull();
      throw new SA.ApiError(0, "CAMERA", msg);
    }
    const stop = () => stream.getTracks().forEach((t) => t.stop());
    try {
      video.srcObject = stream;
      await new Promise((r) => (video.readyState >= 2 ? r() : (video.onloadeddata = r)));
      const canvas = document.createElement("canvas");
      const grab = () => new Promise((resolve) => {
        const w = video.videoWidth, h = video.videoHeight, scale = Math.min(1, 720 / Math.max(w, h));
        canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
        canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height); // raw (un-mirrored) frame
        canvas.toBlob((b) => resolve(b), "image/jpeg", 0.85);
      });

      state("position", "Position your face", "Fit your face inside the frame");
      await sleep(900);
      state("scanning", "Scanning…", "Hold still and look at the camera");
      const n = Math.max(1, (challenge.steps || []).length);
      const frames = [];
      await sleep(450);
      for (let i = 0; i < n; i++) {
        frames.push(await grab());
        if (i < n - 1) await sleep(380);
      }
      state("verifying", "Verifying…", "Matching your face");
      // Freeze the last frame behind the result instead of a black box once the camera stops.
      const still = SA.$(".fs-still", root), url = URL.createObjectURL(frames[frames.length - 1]);
      still.src = url; still.classList.remove("hidden");
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      stop();
      const fd = new FormData();
      fd.append("challengeId", challenge.challengeId);
      frames.forEach((b, i) => fd.append("frames", b, "frame" + i + ".jpg"));
      let result;
      try {
        result = await upload(fd);
      } catch (e) {
        state("failed", "Not verified", e.message || "Please try again");
        await sleep(900);
        throw e;
      }
      if (result && result.passed === false) {
        state("failed", "Not verified", result.message || "Please try again");
        await sleep(1100);
      } else {
        state("success", "Face recognised", "Done");
        await sleep(950);
      }
      return result;
    } finally {
      stop();
      unfull();
    }
  };
})();
