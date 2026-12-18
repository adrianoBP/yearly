import * as lucide from 'lucide';
import { HourWeather, Sky, hourSky } from '../../features/weather';

/** 'hidden' once the weather beside the hours is turned off on this device */
export const WEATHER_KEY = 'dayWeather';
/** Every hour gets its weather once an hour is this tall (rem), else only the labelled ones */
export const HOURLY_WEATHER_REM = 2;

/** Each sky's name, its icon by day and by night, and their colours (CSS classes) */
const SKY: Record<Sky, [string, lucide.IconNode, lucide.IconNode, string, string]> = {
  clear: ['Clear', lucide.Sun, lucide.Moon, 'sun', 'moon'],
  partly: ['Partly cloudy', lucide.CloudSun, lucide.CloudMoon, 'sun', 'moon'],
  cloudy: ['Cloudy', lucide.Cloud, lucide.Cloud, 'cloud', 'cloud'],
  fog: ['Fog', lucide.CloudFog, lucide.CloudFog, 'cloud', 'cloud'],
  drizzle: ['Drizzle', lucide.CloudDrizzle, lucide.CloudDrizzle, 'wet', 'wet'],
  // Two colours: a yellow sun (or the moon's) over a blue rain cloud
  showers: ['Showers', lucide.CloudSunRain, lucide.CloudMoonRain, 'shower', 'shower-night'],
  rain: ['Rain', lucide.CloudRain, lucide.CloudRain, 'wet', 'wet'],
  heavy: ['Heavy rain', lucide.CloudRainWind, lucide.CloudRainWind, 'wet', 'wet'],
  freezing: ['Freezing rain', lucide.CloudRain, lucide.CloudRain, 'wet', 'wet'],
  snow: ['Snow', lucide.CloudSnow, lucide.CloudSnow, 'snow', 'snow'],
  storm: ['Thunderstorms', lucide.CloudLightning, lucide.CloudLightning, 'storm', 'storm'],
};

/** The hour's icon (a moon in the dark, by the day's sunrise and sunset), colour and name */
export function skyLook(
  hour: HourWeather,
  h: number,
  sunTimes: { at: number; rise: boolean }[]
): { icon: lucide.IconNode; tone: string; label: string } {
  const [label, day, night, dayTone, nightTone] = SKY[hourSky(hour)];
  const [rise, set] = [sunTimes.find((s) => s.rise)?.at ?? 0, sunTimes.find((s) => !s.rise)?.at ?? 24 * 60];
  const mid = h * 60 + 30;
  const dark = mid < rise || mid > set;
  return dark ? { icon: night, tone: nightTone, label } : { icon: day, tone: dayTone, label };
}

/** Stronger blue the likelier the rain, hour by hour down the bar */
export function rainGradient(weather: (HourWeather | null)[], run: { start: number; end: number }): string {
  const hours = weather.slice(run.start / 60, run.end / 60);
  const blue = (i: number) => `rgb(59 130 246 / ${(hours[i]?.rain ?? 0) / 100})`;
  const stops = hours.map((_, i) => `${blue(i)} ${(((i + 0.5) / hours.length) * 100).toFixed(1)}%`);
  return `linear-gradient(${blue(0)} 0%, ${stops.join(', ')}, ${blue(hours.length - 1)} 100%)`;
}
