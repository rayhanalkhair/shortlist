"use client";

import { useTranslations } from "next-intl";
import { STORY_ITEMS_MAX } from "../schema";

export interface ItemChoice {
  id: string;
  label: string;
}

/** The bank entries a story draws on. */
export function ItemPicker({
  items,
  chosen,
  onChange,
}: {
  items: ItemChoice[];
  chosen: string[];
  onChange: (ids: string[]) => void;
}) {
  const t = useTranslations("stories");
  if (items.length === 0) return null;
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-sm font-medium">{t("entries", { max: STORY_ITEMS_MAX })}</legend>
      {items.map((item) => (
        <label key={item.id} className="flex min-h-10 cursor-pointer items-center gap-2 sm:min-h-8">
          <input
            type="checkbox"
            className="accent-primary size-[18px] shrink-0"
            checked={chosen.includes(item.id)}
            onChange={(e) => {
              onChange(
                e.target.checked ? [...chosen, item.id] : chosen.filter((id) => id !== item.id),
              );
            }}
          />
          <span className="min-w-0 break-words">{item.label}</span>
        </label>
      ))}
    </fieldset>
  );
}
