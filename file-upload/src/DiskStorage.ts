import * as fs from 'fs';
import path from 'path';
import { MetadataFile } from './FileManager';
import { Storage } from './Storage';

export class DiskStorage implements Storage {
  constructor(
    private readonly directory: string,
    private readonly baseUrl: string,
  ) {}

  initialize = async () => {
    // create the target directory
    await fs.promises.mkdir(this.directory, { recursive: true });
  };

  storeFileBuffer = async (key: string, data: Buffer, mimetype: string) => {
    const pathFragments = key.split('/');
    if (pathFragments.length > 1) {
      const subdir = pathFragments.slice(0, pathFragments.length - 1).join('/');
      if (
        !(await fs.promises
          .stat(this.directory + '/' + subdir)
          .catch(() => false))
      ) {
        await fs.promises.mkdir(`${this.directory}/${subdir}`);
      }
    }
    const filePath = `${this.directory}/${key}`;
    await fs.promises.writeFile(filePath, data);
    return `${this.baseUrl}/${key}`;
  };

  deleteFile = async (fileUrl: string) => {
    const parsed = new URL(fileUrl);
    const pathname = parsed.pathname;
    const baseUrlAsUrl = new URL(this.baseUrl);
    const pathWithoutBase =
      baseUrlAsUrl.pathname && pathname.startsWith(baseUrlAsUrl.pathname)
        ? pathname.slice(baseUrlAsUrl.pathname.length)
        : pathname;
    // URLs are built from the raw file name, and the URL parser percent-encodes
    // only the characters a URL path can't hold (spaces, quotes, non-ASCII...), so
    // decoding exactly those gives the name on disk. Only delete inside the
    // storage directory, whatever the file name decodes to.
    const root = path.resolve(this.directory);
    const candidates = [pathWithoutBase, undoUrlPathEncoding(pathWithoutBase)]
      .map((candidate) => path.resolve(root, `.${path.posix.sep}${candidate}`))
      .filter((candidate) => candidate.startsWith(root + path.sep));
    for (const candidate of candidates) {
      if (await fs.promises.stat(candidate).catch(() => null)) {
        await fs.promises.unlink(candidate);
        return;
      }
    }
    const error = new Error(`File not found: ${pathWithoutBase}`) as NodeJS.ErrnoException;
    error.code = 'ENOENT';
    throw error;
  };
}

// ASCII characters the WHATWG URL parser percent-encodes in a path; it also
// encodes every non-ASCII character as its UTF-8 bytes
const URL_PATH_ENCODED_ASCII = /^[\u0000- "#<>?`{}\u007f]$/;

/**
 * Reverses the URL parser's path encoding: decodes what it encodes and keeps
 * every other %XX sequence exactly as written, since it was in the file name.
 */
function undoUrlPathEncoding(value: string) {
  return value.replace(/(?:%[89a-f][0-9a-f])+|%[0-7][0-9a-f]/gi, (match) => {
    if (/^%[0-7]/.test(match)) {
      const char = String.fromCharCode(parseInt(match.slice(1), 16));
      return URL_PATH_ENCODED_ASCII.test(char) ? char : match;
    }
    // a run of UTF-8 bytes: a non-ASCII character the parser encoded
    try {
      return decodeURIComponent(match);
    } catch (e) {
      return match;
    }
  });
}
