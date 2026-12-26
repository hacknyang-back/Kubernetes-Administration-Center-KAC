// Cube, the cat of KAC: the round picture of the HackNyang home page, ring included, made by scripts/brand_crop.py (docs/brand/PROVENANCE.md).
// It is the product's picture in the menu too. It is round and framed by itself: nothing here puts a tile, a border or a shadow around it.
// It has one face, so what is wrong or well is always said by the text beside it.
export const CUBE_SMALL = '/img/cube-96.png', CUBE_LARGE = '/img/cube-240.png'; // sharp on 2x screens up to 48 and 120 px

export function CubeMascot({ size = 96 }: { size?: number }) {
  return <img className="cube" src={size > 48 ? CUBE_LARGE : CUBE_SMALL} width={size} height={size} alt="Cube (큐브) 마스코트" draggable={false} />;
}

/** Cube's one line of guidance on a screen; the 운영 density hides it like every other explanation. */
export function CubeSay({ text }: { text: string }) {
  return <div className="cube-say learn-only"><span aria-hidden><CubeMascot size={44} /></span><p>{text}</p></div>;
}
