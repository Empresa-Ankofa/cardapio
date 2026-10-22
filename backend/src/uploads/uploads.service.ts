import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Express } from 'express';

export function imageExtension(buffer: Buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  throw new BadRequestException('O ficheiro não parece ser uma imagem PNG, JPEG ou WebP válida.');
}

export function videoExtension(buffer: Buffer) {
  if (buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp') return 'mp4';
  if (buffer.length >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return 'webm';
  throw new BadRequestException('O ficheiro não parece ser um vídeo MP4 ou WebM válido.');
}

export function proofExtension(buffer: Buffer) {
  if (buffer.length >= 5 && buffer.toString('ascii', 0, 5) === '%PDF-') return 'pdf';
  return imageExtension(buffer);
}

export function isStoredMenuImageUrl(url: string, publicBase: string, companyId: number, menuId: number) {
  try {
    const parsed = new URL(url);
    if (parsed.origin !== new URL(publicBase).origin) return false;
    const prefix = `/uploads/companies/${companyId}/menus/${menuId}/`;
    if (!parsed.pathname.startsWith(prefix)) return false;
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$/i.test(parsed.pathname.slice(prefix.length));
  } catch { return false; }
}

export function isStoredMenuVideoUrl(url: string, publicBase: string, companyId: number, menuId: number) {
  try {
    const parsed = new URL(url);
    if (parsed.origin !== new URL(publicBase).origin) return false;
    const prefix = `/uploads/companies/${companyId}/menus/${menuId}/`;
    if (!parsed.pathname.startsWith(prefix)) return false;
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm)$/i.test(parsed.pathname.slice(prefix.length));
  } catch { return false; }
}

@Injectable()
export class UploadsService {
  readonly root = resolve(__dirname, '../../uploads');
  private readonly privateRoot = resolve(__dirname, '../../private-uploads');
  private readonly publicBase: string;

  constructor(config: ConfigService) {
    mkdirSync(this.root, { recursive: true });
    this.publicBase = (config.get<string>('PUBLIC_API_URL') ?? `http://localhost:${config.get<string>('PORT') ?? '3000'}`).replace(/\/+$/, '');
  }

  saveMenuImage(companyId: number, menuId: number, file: Express.Multer.File) {
    return this.save(file, ['companies', String(companyId), 'menus', String(menuId)], 'image');
  }

  saveMenuVideo(companyId: number, menuId: number, file: Express.Multer.File) {
    return this.save(file, ['companies', String(companyId), 'menus', String(menuId)], 'video');
  }

  saveCompanyLogo(companyId: number, file: Express.Multer.File) {
    return this.save(file, ['companies', String(companyId), 'brand'], 'image');
  }

  saveProfileImage(userId: number, file: Express.Multer.File) {
    return this.save(file, ['users', String(userId), 'profile'], 'image');
  }

  async saveOrderProof(ownerId: number, file: Express.Multer.File) {
    return this.savePrivateProof('orders', ownerId, file);
  }

  async saveUpgradeProof(userId: number, file: Express.Multer.File) {
    return this.savePrivateProof('upgrade-requests', userId, file);
  }

  private async savePrivateProof(folder: string, ownerId: number, file: Express.Multer.File) {
    if (!file?.buffer?.length) throw new BadRequestException('Anexa o comprovativo da transferência.');
    if (file.size > 10 * 1024 * 1024) throw new BadRequestException('O comprovativo não pode exceder 10 MB.');
    const extension = proofExtension(file.buffer);
    const filename = `${randomUUID()}.${extension}`;
    const directory = resolve(this.privateRoot, folder, String(ownerId));
    const destination = resolve(directory, filename);
    if (!destination.startsWith(`${this.privateRoot}${sep}`)) throw new BadRequestException('Destino de ficheiro inválido.');
    await mkdir(directory, { recursive: true });
    await writeFile(destination, file.buffer, { flag: 'wx' });
    return `${folder}/${ownerId}/${filename}`;
  }

  async readOrderProof(relativePath: string) {
    const destination = resolve(this.privateRoot, relativePath);
    if (!destination.startsWith(`${this.privateRoot}${sep}`)) throw new BadRequestException('Ficheiro inválido.');
    return readFile(destination);
  }

  async removeOrderProof(relativePath: string) {
    const destination = resolve(this.privateRoot, relativePath);
    if (!destination.startsWith(`${this.privateRoot}${sep}`)) return;
    await rm(destination, { force: true });
  }

  isMenuImageUrl(url: string, companyId: number, menuId: number) {
    return isStoredMenuImageUrl(url, this.publicBase, companyId, menuId);
  }

  isMenuVideoUrl(url: string, companyId: number, menuId: number) {
    return isStoredMenuVideoUrl(url, this.publicBase, companyId, menuId);
  }

  async removeMenuDirectory(companyId: number, menuId: number) {
    await rm(resolve(this.root, 'companies', String(companyId), 'menus', String(menuId)), { recursive: true, force: true });
  }

  removeMenuFile(companyId: number, menuId: number, url?: string | null) {
    return this.removeOwnedFile(url, ['companies', String(companyId), 'menus', String(menuId)]);
  }

  removeCompanyLogo(companyId: number, url?: string | null) {
    return this.removeOwnedFile(url, ['companies', String(companyId), 'brand']);
  }

  removeProfileImage(userId: number, url?: string | null) {
    return this.removeOwnedFile(url, ['users', String(userId), 'profile']);
  }

  private async save(file: Express.Multer.File, folders: string[], kind: 'image' | 'video') {
    if (!file?.buffer?.length) throw new BadRequestException(`Seleciona ${kind === 'video' ? 'um vídeo' : 'uma imagem'} para carregar.`);
    const maxSize = kind === 'video' ? 12 * 1024 * 1024 : 5 * 1024 * 1024;
    if (file.size > maxSize) throw new BadRequestException(kind === 'video' ? 'O vídeo não pode exceder 12 MB.' : 'A imagem não pode exceder 5 MB.');
    const extension = kind === 'video' ? videoExtension(file.buffer) : imageExtension(file.buffer);
    const filename = `${randomUUID()}.${extension}`;
    const directory = resolve(this.root, ...folders);
    const destination = resolve(directory, filename);
    if (!destination.startsWith(`${this.root}${sep}`)) throw new BadRequestException('Destino de ficheiro inválido.');
    await mkdir(directory, { recursive: true });
    await writeFile(destination, file.buffer, { flag: 'wx' });
    const path = relative(this.root, destination).split(sep).join('/');
    return `${this.publicBase}/uploads/${path}`;
  }

  private async removeOwnedFile(url: string | null | undefined, folders: string[]) {
    if (!url) return;
    let parsed: URL;
    try { parsed = new URL(url); } catch { return; }
    if (parsed.origin !== new URL(this.publicBase).origin) return;
    const expectedPath = `/uploads/${folders.join('/')}/`;
    if (!parsed.pathname.startsWith(expectedPath)) return;
    let decodedPath: string;
    try { decodedPath = decodeURIComponent(parsed.pathname.slice('/uploads/'.length)); } catch { return; }
    const filename = basename(decodedPath);
    if (!filename || filename === '.' || filename === '..') return;
    const destination = resolve(this.root, decodedPath);
    if (!destination.startsWith(`${this.root}${sep}`) || dirname(destination) !== resolve(this.root, ...folders)) return;
    await rm(destination, { force: true });
  }
}
