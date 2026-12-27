// Turns whatever the phone hands over into two JPEGs: one to look at, one small
// for the timeline. Phone photos are often 5 to 12 MB; these come to about 0.7 MB.
const FULL = { side: 2000, quality: 0.82, max: 3_500_000 };
const THUMB = { side: 520, quality: 0.72, max: 250_000 };

const open = (blob) =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => resolve({ image, done: () => URL.revokeObjectURL(url) });
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('unreadable'));
    };
    image.src = url;
  });

// iPhone photos (HEIC) carry their type a few bytes in, whatever the file is called.
async function isHeic(file) {
  const head = new TextDecoder('latin1').decode(await file.slice(0, 32).arrayBuffer());
  return head.slice(4, 8) === 'ftyp' && /hei[cxms]|hev[cx]|mif1|msf1/.test(head.slice(8));
}

async function decode(file) {
  try {
    return await open(file); // Safari opens HEIC by itself
  } catch {
    if (!(await isHeic(file))) throw new Error("isn't a picture this browser can open");
    const { heicTo } = await import('/vendor/heic-to.js');
    return open(await heicTo({ blob: file, type: 'image/jpeg', quality: 0.92 }));
  }
}

async function shrink(image, { side, quality, max }) {
  const longest = Math.max(image.naturalWidth, image.naturalHeight);
  for (let limit = side; ; limit *= 0.75, quality -= 0.08) {
    const scale = Math.min(1, limit / longest);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const paint = canvas.getContext('2d');
    paint.fillStyle = '#fff'; // see-through PNGs would otherwise turn black
    paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.imageSmoothingQuality = 'high';
    paint.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', quality));
    const { width: w, height: h } = canvas;
    canvas.width = canvas.height = 0; // iPhones run out of canvas memory otherwise
    if (!blob) throw new Error("couldn't be shrunk on this device");
    if (blob.size <= max || limit < 300) return { blob, w, h };
  }
}

export async function prepare(file) {
  const { image, done } = await decode(file);
  try {
    const full = await shrink(image, FULL);
    const thumb = await shrink(image, THUMB);
    const form = new FormData();
    form.set('full', full.blob, 'full.jpg');
    form.set('thumb', thumb.blob, 'thumb.jpg');
    form.set('w', full.w);
    form.set('h', full.h);
    return form;
  } finally {
    done();
  }
}
