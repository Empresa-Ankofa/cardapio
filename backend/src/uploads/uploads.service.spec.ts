import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { imageExtension, isStoredMenuImageUrl, isStoredMenuVideoUrl, videoExtension } from './uploads.service.js';

describe('imageExtension', () => {
  it('recognizes PNG, JPEG and WebP from their file signatures', () => {
    expect(imageExtension(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe('png');
    expect(imageExtension(Buffer.from([0xff, 0xd8, 0xff]))).toBe('jpg');
    expect(imageExtension(Buffer.from('RIFF0000WEBP'))).toBe('webp');
  });

  it('rejects unsupported or spoofed file content', () => {
    expect(() => imageExtension(Buffer.from('<svg></svg>'))).toThrow(BadRequestException);
  });
});

describe('videoExtension', () => {
  it('recognizes MP4 and WebM from their file signatures', () => {
    expect(videoExtension(Buffer.from('0000ftypisom'))).toBe('mp4');
    expect(videoExtension(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))).toBe('webm');
  });

  it('rejects unsupported or spoofed file content', () => {
    expect(() => videoExtension(Buffer.from('not a video'))).toThrow(BadRequestException);
  });
});

describe('isStoredMenuImageUrl', () => {
  const publicBase = 'http://localhost:3000';
  const valid = 'http://localhost:3000/uploads/companies/7/menus/12/550e8400-e29b-41d4-a716-446655440000.webp';

  it('accepts an image only from the matching company and menu folder', () => {
    expect(isStoredMenuImageUrl(valid, publicBase, 7, 12)).toBe(true);
    expect(isStoredMenuImageUrl(valid, publicBase, 8, 12)).toBe(false);
    expect(isStoredMenuImageUrl(valid, publicBase, 7, 13)).toBe(false);
  });

  it('rejects external URLs and path traversal', () => {
    expect(isStoredMenuImageUrl('https://example.com/image.jpg', publicBase, 7, 12)).toBe(false);
    expect(isStoredMenuImageUrl(`${publicBase}/uploads/companies/7/menus/12/../brand/logo.png`, publicBase, 7, 12)).toBe(false);
  });
});

describe('isStoredMenuVideoUrl', () => {
  const publicBase = 'http://localhost:3000';
  const valid = 'http://localhost:3000/uploads/companies/7/menus/12/550e8400-e29b-41d4-a716-446655440000.mp4';

  it('accepts a video only from the matching company and menu folder', () => {
    expect(isStoredMenuVideoUrl(valid, publicBase, 7, 12)).toBe(true);
    expect(isStoredMenuVideoUrl(valid, publicBase, 8, 12)).toBe(false);
    expect(isStoredMenuVideoUrl(valid, publicBase, 7, 13)).toBe(false);
  });

  it('rejects external URLs and non-video extensions', () => {
    expect(isStoredMenuVideoUrl('https://example.com/video.mp4', publicBase, 7, 12)).toBe(false);
    expect(isStoredMenuVideoUrl(valid.replace('.mp4', '.jpg'), publicBase, 7, 12)).toBe(false);
  });
});
