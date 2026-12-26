// The recording loads after the tap only. States: idle, loading (Stop), playing, error.
// Phone: full screen, else in the page at most 80 % of the screen height. Wide screen: in the page.
// A touch screen less than 500 px high is a phone on its side: it gets full screen too.
// The browser gives full screen only during the tap. So the tap asks for the whole recording block: it shows
// the loading card (with Stop) and then the video. iPhone Safari has full screen for a <video> only, after its
// metadata: there the card loads in the page and the video goes to full screen when it plays.
type FullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

for (const root of document.querySelectorAll<HTMLElement>('.help-rec')) {
  const get = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const card = get('.help-card:not(.help-card-error)');
  const error = get('.help-card-error');
  const player = get('.help-player');
  const go = get<HTMLAnchorElement>('.help-rec-go');
  const stop = get('.help-rec-stop');
  const close = get('.help-rec-close');
  const loading = get('.help-card-loading');
  const progress = get<HTMLProgressElement>('.help-progress');
  const bytes = Number(root.dataset.bytes);
  const wide = window.matchMedia('(min-width: 768px)');
  const phoneOnItsSide = window.matchMedia('(pointer: coarse) and (max-height: 500px)');
  const inPage = () => wide.matches && !phoneOnItsSide.matches;
  let video: FullscreenVideo | null = null;
  let full = false; // this block is in full screen

  const leaveFullScreen = () => {
    full = false;
    if (document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
  };

  const mb = (n: number) => {
    const s = (n / 1_000_000).toFixed(1);
    return loading.dataset.comma === undefined ? s : s.replace('.', ',');
  };
  const show = (state: 'idle' | 'loading' | 'playing' | 'error') => {
    card.hidden = state === 'playing' || state === 'error';
    error.hidden = state !== 'error';
    player.hidden = state !== 'playing' && state !== 'loading';
    player.classList.toggle('help-player-waiting', state === 'loading');
    player.inert = state === 'loading'; // no Tab stop and no screen reader in the part that is out of view
    for (const el of root.querySelectorAll<HTMLElement>('.help-card-idle')) el.hidden = state === 'loading';
    go.hidden = state === 'loading';
    stop.hidden = loading.hidden = progress.hidden = state !== 'loading';
  };

  const remove = () => {
    if (!video) return;
    const v = video;
    video = null;
    v.pause();
    v.removeAttribute('src'); // stops the download
    v.load();
    v.remove();
  };
  const reset = (focus = true) => {
    remove();
    show('idle');
    leaveFullScreen();
    if (focus) go.focus();
  };
  const fail = () => {
    remove();
    show('error');
    leaveFullScreen(); // the message and the steps are in the page
    get('.help-rec-retry').focus();
  };

  const loaded = () => {
    if (!video) return;
    const ranges = video.buffered;
    const part = ranges.length && video.duration ? ranges.end(ranges.length - 1) / video.duration : 0;
    progress.value = part;
    loading.textContent = loading.dataset.template!.replace('{done}', mb(bytes * part));
  };

  const play = () => {
    const v = video!;
    show('playing');
    v.currentTime = 0;
    v.focus();
    if (inPage()) player.scrollIntoView({ block: 'nearest' }); // the video and Close, both in view
    // iPhone only: a browser with full screen for any element was asked during the tap.
    if (inPage() || typeof root.requestFullscreen === 'function') return;
    try {
      v.webkitEnterFullscreen?.();
    } catch {
      /* stays in the page */
    }
  };

  const start = () => {
    remove();
    const v = document.createElement('video') as FullscreenVideo;
    video = v;
    v.muted = true; // the recordings have no sound
    v.playsInline = true;
    v.controls = true;
    v.preload = 'auto';
    v.setAttribute('aria-label', root.dataset.title!);
    v.src = root.dataset.src!;
    v.addEventListener('progress', loaded);
    v.addEventListener('error', () => video === v && fail());
    v.addEventListener('webkitendfullscreen', () => reset());
    player.prepend(v);
    loading.textContent = loading.dataset.template!.replace('{done}', mb(0));
    progress.value = 0;
    show('loading');
    stop.focus();
    const ask = () =>
      v.play().catch((e: Error) => {
        if (video !== v || e.name === 'AbortError') return;
        // Autoplay refused: show the video with its own play button.
        if (e.name === 'NotAllowedError') {
          show('playing');
          v.focus();
        } else fail();
      });
    // While it loads, the video is out of view, and a browser can pause a video that the reader cannot see.
    // Then "playing" never comes. So the first of these events shows the video, and play is asked again.
    let shown = false;
    const reveal = () => {
      if (shown || video !== v) return;
      shown = true;
      play();
      requestAnimationFrame(() => video === v && ask()); // after the video has its size
    };
    for (const event of ['canplay', 'playing', 'pause']) v.addEventListener(event, reveal);
    ask();
    // Ask now, while the browser still accepts the tap. A refusal leaves everything in the page.
    if (!inPage()) {
      root
        .requestFullscreen?.()
        .then(() => {
          if (video) full = true;
          else leaveFullScreen();
        })
        .catch(() => {});
    }
  };

  // A tap on any part of the card starts the recording (the link is stretched over the card).
  go.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    start();
  });
  get('.help-rec-retry').addEventListener('click', start);
  // The reader left full screen (Back, Escape, the button of the phone): back to the steps.
  root.addEventListener('fullscreenchange', () => {
    if (full && !document.fullscreenElement) reset();
  });
  stop.addEventListener('click', () => reset());
  close.addEventListener('click', () => reset());
  root.addEventListener('keydown', (e) => e.key === 'Escape' && video && reset());
}
