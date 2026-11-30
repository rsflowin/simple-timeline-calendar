import type { ISODate } from './dates';

/** Rotation order for new tags — first tag gets blue, not gray. */
export const TAG_COLORS = [
  'blue',
  'green',
  'orange',
  'purple',
  'pink',
  'red',
  'yellow',
  'teal',
  'indigo',
  'lime',
  'magenta',
  'cyan',
  'olive',
  'brown',
  'gray',
] as const;
export type TagColor = (typeof TAG_COLORS)[number];

export interface Tag {
  id: string;
  name: string;
  color: TagColor;
}

export interface Task {
  id: string;
  title: string;
  details: string;
  start: ISODate;
  /** Inclusive. */
  end: ISODate;
  tagIds: string[];
  createdAt: string;
  updatedAt: string;
}

/** The undoable document. */
export interface RoadmapDoc {
  tasks: Task[];
  tags: Tag[];
}

/** One calendar = one RoadmapDoc file. Not undoable; `hidden` is shared through the server. */
export interface Calendar {
  id: string;
  name: string;
  color: TagColor;
  hidden: boolean;
}

/** Calendar id → its document. */
export type Docs = Readonly<Record<string, RoadmapDoc>>;

export const FILE_FORMAT = 'timeline-calendar';
export const FILE_VERSION = 1;
export const CALENDARS_FORMAT = 'timeline-calendar-calendars';
export const CALENDARS_VERSION = 1;
/** The calendar existing data migrates into. */
export const DEFAULT_CALENDAR: Calendar = {
  id: 'default',
  name: 'Default',
  color: 'blue',
  hidden: false,
};

export const LIMITS = {
  title: 200,
  details: 10_000,
  tagName: 50,
  calendarName: 50,
  id: 100,
} as const;
