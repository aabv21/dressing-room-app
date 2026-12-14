// Today's occasion from the phone's calendars: the events are read and dropped here, and only the
// occasion comes out (docs/app.md#the-calendar-srccalendar).
import { EntityTypes, getCalendars, listEvents, type ExpoCalendarEvent } from 'expo-calendar';

import type { Occasion } from '../closet/catalog';
import { hasCalendarAccess } from './calendarAccess';
import { localDayBounds, occasionFromEvents, type DayEvent } from './occasionFromEvents';

// iOS reports 'cancelled' and Android 'canceled' (the enum's spelling): both mean the event is off.
const CANCELED_STATUSES: ReadonlySet<string> = new Set(['canceled', 'cancelled']);

function dayEvent(event: ExpoCalendarEvent): DayEvent[] {
  if (CANCELED_STATUSES.has(event.status)) return [];
  const start = new Date(event.startDate);
  const end = new Date(event.endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
  return [{ title: typeof event.title === 'string' ? event.title : '', start, end, allDay: event.allDay }];
}

/**
 * The occasion `day`'s events (`YYYY-MM-DD`, local) name, or null. Without access it reads nothing, and
 * any error is null, never logged or reported: an error's text could carry a title.
 */
export async function calendarOccasion(day: string): Promise<Occasion | null> {
  try {
    if (!(await hasCalendarAccess())) return null;
    // `isVisible` is Android's "shown in the Calendar app"; iOS leaves it out.
    const calendars = (await getCalendars(EntityTypes.EVENT)).filter((calendar) => calendar.isVisible !== false);
    if (calendars.length === 0) return null;
    const { start, end } = localDayBounds(day);
    const events = await listEvents(calendars, start, end);
    return occasionFromEvents(events.flatMap(dayEvent), day);
  } catch {
    return null;
  }
}
