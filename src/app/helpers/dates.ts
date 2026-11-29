import type { TimePeriod } from '../types';

// "2:14 PM" in the device's local time.
export function clockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  let hour = date.getHours();
  const minute = String(date.getMinutes()).padStart(2, '0');
  const suffix = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12;
  if (hour === 0) hour = 12;
  return `${hour}:${minute} ${suffix}`;
}

export function relativeActivity(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Date.now() - then;
  if (diff < 60_000) return 'just now';
  const hours = Math.floor(diff / 3_600_000);
  if (hours < 1) return `${Math.max(1, Math.floor(diff / 60_000))}m ago`;
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

// The device-local calendar day of a timestamp (an evening entry in the US is
// still today, not tomorrow as a UTC slice would make it).
export function localDayOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function localDateStamp() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function currentDateLabel() {
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
    .format(new Date())
    .toUpperCase();
}

export function addDaysStamp(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatTwelveHourInput(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  const hourLength = digits.length === 3 && !digits.startsWith('0') ? 1 : 2;
  return `${digits.slice(0, hourLength)}:${digits.slice(hourLength)}`;
}

export function storedTimeToTwelveHour(value?: string): { time: string; timePeriod: TimePeriod } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value || '');
  if (!match) return { time: '', timePeriod: 'AM' };
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return { time: '', timePeriod: 'AM' };
  return {
    time: `${hour % 12 || 12}:${String(minute).padStart(2, '0')}`,
    timePeriod: hour >= 12 ? 'PM' : 'AM',
  };
}

export function twelveHourToStoredTime(value: string, period: TimePeriod): string | null {
  const digits = value.replace(/\D/g, '');
  if (!digits) return null;
  const hourDigits = digits.length <= 2 ? digits : digits.slice(0, digits.length - 2);
  const minuteDigits = digits.length <= 2 ? '00' : digits.slice(-2);
  const hour = Number(hourDigits);
  const minute = Number(minuteDigits);
  if (!Number.isInteger(hour) || hour < 1 || hour > 12 || !Number.isInteger(minute) || minute > 59) return null;
  const hour24 = (hour % 12) + (period === 'PM' ? 12 : 0);
  return `${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
