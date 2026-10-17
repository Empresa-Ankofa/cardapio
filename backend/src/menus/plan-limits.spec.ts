import { describe, expect, it } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { assertMenuCapacity } from './plan-limits.js';

describe('assertMenuCapacity', () => {
  it('permite criar enquanto há vagas no plano', () => {
    expect(() => assertMenuCapacity(2, 3)).not.toThrow();
  });

  it('rejeita o quarto menu no plano Free', () => {
    try {
      assertMenuCapacity(3, 3);
      throw new Error('Deveria rejeitar o menu excedente.');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toMatchObject({ code: 'MENU_LIMIT_REACHED' });
    }
  });

  it('permite quantidade ilimitada quando o limite é nulo', () => {
    expect(() => assertMenuCapacity(500, null)).not.toThrow();
  });
});
