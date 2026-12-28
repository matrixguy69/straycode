import { useEffect, useState } from "react";
import type { Settings } from "../../state/settings";
import { useApp } from "../../state/store";

/** Light or dark, as the theme really shows itself, and the colour of the bar above. */
function useTheme() {
  const own = useApp((s) => s.settings.myTheme);
  const read = () => {
    const style = getComputedStyle(document.documentElement);
    return `${style.colorScheme === "light" ? "day" : "night"} ${style.getPropertyValue("--wing").trim()}`;
  };
  const [theme, setTheme] = useState(read);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another theme of one's own has the same name
  useEffect(() => {
    const look = () => setTheme(read());
    const watch = new MutationObserver(look);
    watch.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    look();
    return () => watch.disconnect();
  }, [own]);
  const [light, top = ""] = theme.split(" ");
  return { day: light === "day", top };
}

/** Whether it is day in the street. `light`: the theme is a light one. */
export const isDay = (wish: Settings["streetTime"], light: boolean, hour: number) =>
  wish === "theme" ? light : wish === "clock" ? hour >= 7 && hour < 19 : wish === "day";

/** The light in the street, as the user wants it, and the colour of the bar above. */
export function useStreetLight() {
  const { day: light, top } = useTheme();
  const wish = useApp((s) => s.settings.streetTime);
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    if (wish !== "clock") return;
    const look = () => setHour(new Date().getHours());
    look();
    const timer = setInterval(look, 60_000);
    return () => clearInterval(timer);
  }, [wish]);
  return { day: isDay(wish, light, hour), top };
}
