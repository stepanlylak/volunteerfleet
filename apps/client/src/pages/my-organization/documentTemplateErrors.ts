import type { AxiosError } from 'axios';

export function templateDeleteErrorMessage(error: unknown): string {
  return (error as AxiosError).response?.status === 409
    ? 'Шаблон використовується в документах. Щоб видалити шаблон, спершу видаліть ці документи.'
    : 'Не вдалося видалити шаблон';
}
