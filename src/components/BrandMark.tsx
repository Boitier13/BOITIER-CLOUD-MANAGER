import symbol from '../assets/boitier-symbol.png?inline';

/** Symbole extrait du logo fourni : le nom est affiché à côté dans l'interface. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return <img src={symbol} width={size} height={size} alt="" aria-hidden="true" />;
}
