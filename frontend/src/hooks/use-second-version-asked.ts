import { useEffect, useRef } from "react";

export function useSecondVersionAsked({
  settingsOpen,
  pickerOpen,
  setPickerOpen,
  twoVersions,
  second,
  busy,
  switchOff,
}: {
  settingsOpen: boolean;
  pickerOpen: boolean;
  setPickerOpen: (open: boolean) => void;
  twoVersions: boolean;
  second: string;
  busy: boolean;
  switchOff: () => void;
}) {
  const wasSettingsOpen = useRef(settingsOpen);
  useEffect(() => {
    const closed = wasSettingsOpen.current && !settingsOpen;
    wasSettingsOpen.current = settingsOpen;
    if (!twoVersions || second) return;
    if (closed) setPickerOpen(true);
    else if (!settingsOpen && !pickerOpen && !busy) switchOff();
  });
}
