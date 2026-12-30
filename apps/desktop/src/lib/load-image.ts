/** Loads a picture; rejects when it cannot be read. */
export async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = reject;
    img.src = url;
  });
  return img;
}
