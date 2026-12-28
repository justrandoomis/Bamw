// Geometric test corpus only. No real covers and no user photos.
import sharp from "sharp";

export async function picture(seed, square = false) {
  let state = seed + 1;
  const random = (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 4294967296) * n);
  };
  const palette = [
    ["#1e2349", "#00adff", "#f73453", "#fbe190", "#f6fffb"],
    ["#102d3b", "#478f74", "#96ffbb", "#fefee4", "#e1463f"],
    ["#4a0431", "#ffd4e6", "#fc445e", "#db814f", "#ffeffe"],
  ][seed % 3];
  const height = square ? 320 : 480;
  let svg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="' + height + '">';
  svg += '<rect width="320" height="' + height + '" fill="' + palette[0] + '"/>';
  for (let i = 0; i < 22; i++) {
    const x = random(320),
      y = random(height),
      radius = 8 + random(86);
    const colour = palette[1 + random(4)];
    svg +=
      i % 2
        ? '<circle cx="' + x + '" cy="' + y + '" r="' + radius + '" fill="' + colour + '"/>'
        : '<rect width="' +
          (100 + radius) +
          '" height="' +
          (radius + 6) +
          '" x="' +
          (x - 80) +
          '" y="' +
          y +
          '" fill="' +
          colour +
          '" transform="rotate(' +
          random(180) +
          " " +
          x +
          " " +
          y +
          ')"/>';
  }
  svg += '<path d="M0 0h320v24H0z" fill="#d22738"/><path d="M10 6h80v12H10z" fill="#fff"/></svg>';
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function fixtures() {
  const products = [];
  const images = new Map();
  for (let i = 0; i < 24; i++) {
    const name = i + ".png";
    images.set(name, await picture(i));
    images.set("square-" + name, await picture(i + 24, true));
    products.push({
      id: "cover-" + i,
      title: "Orbit " + (i + 1),
      kind: "game",
      category: "games",
      platform: "switch1",
      price: 7000,
      cartridgeImage: "/covers/" + name,
      nintendoCardImage: "/covers/square-" + name,
      coverImage: "/covers/" + name,
      types: [
        { id: "off", name: "Offline", price: 7000 },
        { id: "on", name: "Online", price: 18000 },
      ],
    });
  }
  products.push({
    ...products[0],
    id: "cover-twin",
    platform: "switch2",
    title: "Orbit 1 Switch 2 Edition",
  });
  products.push({ ...products[0], id: "cover-hidden", isHidden: true, sales: 999999 });
  products.push({ ...products[0], id: "cover-deleted", _deleted: true });
  return { products, images };
}
