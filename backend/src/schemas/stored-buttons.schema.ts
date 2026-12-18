import { z } from 'zod';
import type { KeyboardButtonDto } from '../crud/dto/keyboard.dto.js';

/** Raw shape of an entry inside a persisted button snapshot. */
type RawButtonLike = {
  title?: unknown;
  callbackData?: unknown;
};

/**
 * Reads a persisted `Message.buttons` / `ButtonPreset.buttons` Json column
 * into the typed array. Lenient by design: anything that does not look
 * like `[{ title, callbackData }, ...]` yields `null` so a corrupted row
 * never crashes the console or the chat UI; callers treat `null` as "no
 * buttons". Values pass through verbatim (no trimming) — what was stored
 * already went through `buttonsSchema`.
 */
export const storedButtonsSchema = z
  .unknown()
  .transform((value): KeyboardButtonDto[] | null => {
    if (!Array.isArray(value) || value.length === 0) {
      return null;
    }
    const out: KeyboardButtonDto[] = [];
    for (const raw of value as RawButtonLike[]) {
      if (!raw || typeof raw !== 'object') {
        return null;
      }
      if (
        typeof raw.title !== 'string' ||
        typeof raw.callbackData !== 'string'
      ) {
        return null;
      }
      out.push({ title: raw.title, callbackData: raw.callbackData });
    }
    return out;
  });
