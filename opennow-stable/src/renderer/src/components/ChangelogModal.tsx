import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { JSX } from "react";
import type { ChangelogEntry } from "../lib/changelog";

export interface ChangelogModalProps {
  entries: ChangelogEntry[];
  onClose: () => void;
}

export function ChangelogModal({ entries, onClose }: ChangelogModalProps): JSX.Element | null {
  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="rh-overlay" role="dialog" aria-modal="true" aria-label="Changelog">
      <button type="button" className="rh-backdrop" onClick={onClose} aria-label="Close" />
      <div className="rh-card">
        <div className="rh-header">
          <div className="rh-kicker">What's new</div>
          <h2 className="rh-title">Changelog</h2>
          <button type="button" className="rh-close-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="rh-body">
          {entries.map((entry) => (
            <div key={entry.version} className="changelog-entry">
              <h3 className="changelog-version">
                v{entry.version}
                <span className="changelog-date">{entry.date}</span>
              </h3>
              {entry.sections.map((section) => (
                <div key={section.title} className="changelog-section">
                  <h4 className="changelog-section-title">{section.title}</h4>
                  <ul className="changelog-list">
                    {section.items.map((item) => (
                      <li key={item} className="changelog-item">{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="rh-footer">
          <button type="button" className="rh-btn-primary" onClick={onClose} autoFocus>
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
