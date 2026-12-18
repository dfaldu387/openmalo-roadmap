// Project colours. Stored project colour names map to these hex values in one place.
// Chart and timeline fills are data colours, so they are not theme tokens; everything
// else in the UI uses the tokens in index.css.
export const PROJECT_HEX: Record<string, string> = {
  teal: "#16877B",
  coral: "#E99A72",
  lavender: "#9188C7",
  sky: "#78A9CF",
  amber: "#D89A45",
  emerald: "#419777",
  rose: "#D46D69",
  indigo: "#6F7BC2",
  violet: "#7C6FB8",
  orange: "#E9873F",
  lime: "#7FA65A",
  slate: "#929D97",
};

export const NEUTRAL_HEX = PROJECT_HEX.slate!;

export function projectHex(colour: string | null | undefined): string {
  if (colour && PROJECT_HEX[colour]) return PROJECT_HEX[colour]!;
  if (colour && /^#[0-9a-fA-F]{6}$/.test(colour)) return colour;
  return NEUTRAL_HEX;
}
