import { Dialog } from "./ui";
import { Kbd } from "./ui";

const ROWS: Array<[string, string]> = [
  ["/", "Search"],
  ["T", "Go to today"],
  ["[ and ]", "Zoom out and in"],
  ["J and K", "Move between rows"],
  ["Enter", "Open the selected row"],
  ["E", "Edit the open item"],
  ["Esc", "Close"],
  ["Ctrl or ⌘ + K", "Command palette"],
  ["?", "This list"],
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Keyboard shortcuts">
      <dl className="grid grid-cols-[160px_1fr] gap-x-4 gap-y-2 text-sm">
        {ROWS.map(([keys, what]) => (
          <div key={keys} className="contents">
            <dt>
              <Kbd>{keys}</Kbd>
            </dt>
            <dd className="text-ink-2">{what}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}
