import { useSyncExternalStore } from "react";
import { getTelegram, onTelegramChanged, type TelegramState } from "../services/telegram";

export function useTelegram(): TelegramState {
  return useSyncExternalStore(onTelegramChanged, getTelegram);
}
