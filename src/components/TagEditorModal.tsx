import React, { useState } from 'react';
import { AppSettings, STANDARD_TAG_IDS, StandardTagId } from '../types/scanner';
import { StandardTagIcon } from './TagIcons';

interface TagEditorModalProps {
  initialTags: StandardTagId[];
  settings: AppSettings;
  onSave: (tags: StandardTagId[]) => void;
  onClose: () => void;
}

export const TagEditorModal: React.FC<TagEditorModalProps> = ({
  initialTags,
  settings,
  onSave,
  onClose,
}) => {
  const [selected, setSelected] = useState<Set<StandardTagId>>(
    () => new Set(initialTags)
  );

  const toggleTag = (tag: StandardTagId) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) {
        next.delete(tag);
      } else {
        next.add(tag);
      }
      return next;
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tag-editor-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <h2
          id="tag-editor-title"
          className="text-lg font-semibold text-slate-900 mb-4"
        >
          Étiquettes
        </h2>

        <div className="grid grid-cols-7 gap-1.5 py-2">
          {STANDARD_TAG_IDS.map((tagId) => {
            const isActive = selected.has(tagId);
            const label = settings.tags[tagId] || tagId;
            return (
              <button
                key={tagId}
                type="button"
                onClick={() => toggleTag(tagId)}
                title={label}
                aria-label={label}
                aria-pressed={isActive}
                className={`min-h-[44px] flex flex-col items-center justify-center rounded-xl p-1.5 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#00E676]/15 ring-2 ring-[#00E676]'
                    : 'bg-slate-100 hover:bg-slate-200'
                }`}
              >
                <StandardTagIcon tagId={tagId} active={isActive} className="w-6 h-6" />
              </button>
            );
          })}
        </div>

        <div className="mt-2 flex flex-wrap gap-x-2 gap-y-1 text-xs text-slate-500 min-h-[20px]">
          {Array.from(selected).length > 0 ? (
            Array.from(selected)
              .map((id) => settings.tags[id] || id)
              .join(' · ')
          ) : (
            <span>Touchez les icônes pour classer ce document</span>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() => onSave(Array.from(selected))}
            className="min-h-[44px] px-5 py-2 text-sm font-semibold text-zinc-950 bg-[#00E676] hover:bg-[#00C853] rounded-xl transition-colors cursor-pointer"
          >
            Valider
          </button>
        </div>
      </div>
    </div>
  );
};
