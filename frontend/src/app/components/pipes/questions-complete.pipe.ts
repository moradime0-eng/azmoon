import { Pipe, PipeTransform } from '@angular/core';
import { AbstractControl } from '@angular/forms';

@Pipe({ name: 'questionsComplete' })
export class QuestionsCompletePipe implements PipeTransform {
  transform(controls: AbstractControl[]): number {
    if (!Array.isArray(controls)) return 0;

    return controls.filter(q => {
      const hasText = !!(q.get('questionText')?.value?.trim());
      const type    = q.get('questionType')?.value;

      if (type === 'descriptive') return hasText;

      const hasCorrect = (q.get('options') as any)?.controls
        ?.some((o: AbstractControl) => o.get('isCorrect')?.value === true) ?? false;

      return hasText && hasCorrect;
    }).length;
  }
}