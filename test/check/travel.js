import { Drive } from '../../src/drive.js';

/** A drive with these trips, whose `start` is when the ship begins to move. */
export function travel(trips, c) {
  const drive = new Drive();
  drive.time = -1e3;
  for (const { start, speed, ramp } of trips) {
    drive.go(speed, c, ramp);
    drive.trips[0].start = start;
    drive.time = drive.trips[0].end;
  }
  return drive;
}
