import { Pipe, PipeTransform } from '@angular/core';
import {
  format,
  FormatOptions,
  Locale
} from 'date-fns-jalali';
import { faIR } from 'date-fns-jalali/locale';

type JalaliFormat = 'short' | 'medium' | 'long' | 'datetime';

@Pipe({
  name: 'jalaliDate',
  standalone: true
})
export class JalaliDatePipe implements PipeTransform {

  transform(
    value: number | string | Date | undefined | null,
    dateFormat: JalaliFormat | string = 'short'
  ): string {

    if (!value) return '';

    const date = new Date(value);
    if (isNaN(date.getTime())) return '';

    try {
      switch (dateFormat) {
        case 'short':
          return format(date, 'yyyy/MM/dd');

        case 'medium':
          return formatWithOptions(
            { locale: faIR },
            date,
            'dd MMMM yyyy'
          );

        case 'long':
          return formatWithOptions(
            { locale: faIR },
            date,
            'EEEE dd MMMM yyyy'
          );

        case 'datetime':
          return format(date, 'yyyy/MM/dd - HH:mm');

        default:
          return format(date, dateFormat);
      }

    } catch {
      return '';
    }
  }
}

function formatWithOptions(arg0: { locale: Locale; }, date: Date, arg2: string): string {
  throw new Error('Function not implemented.');
}
