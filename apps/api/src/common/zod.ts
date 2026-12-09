import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/** Валідація тіла запиту zod-схемою з українськими повідомленнями про помилки. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const parsed = this.schema.safeParse(value);
    if (parsed.success) return parsed.data;
    const details = parsed.error.issues.map((i) => `${i.path.join('.') || 'тіло'}: ${i.message}`);
    throw new BadRequestException({ message: 'Некоректні дані запиту', details });
  }
}
