import { BadRequestException } from "@nestjs/common";
import { compareEthiopianDates, parseEthiopianIso, todayInAddisAbaba, type EthiopianDate } from "@hayat/ethiopian-calendar";

/** Converts malformed calendar input into a client error instead of an unhandled server error. */
export function parseEthiopianDate(value: string, fieldLabel: string): EthiopianDate {
  try {
    return parseEthiopianIso(value);
  } catch {
    throw new BadRequestException(`${fieldLabel} must be a valid Ethiopian calendar date (YYYY-MM-DD E.C.).`);
  }
}

export function rejectFutureEthiopianDate(value: EthiopianDate, fieldLabel: string): void {
  if (compareEthiopianDates(value, todayInAddisAbaba()) > 0) {
    throw new BadRequestException(`${fieldLabel} cannot be in the future.`);
  }
}

export function rejectEthiopianDateBefore(value: EthiopianDate, minimum: EthiopianDate, fieldLabel: string): void {
  if (compareEthiopianDates(value, minimum) < 0) {
    throw new BadRequestException(`${fieldLabel} must be on or after the preceding date.`);
  }
}
