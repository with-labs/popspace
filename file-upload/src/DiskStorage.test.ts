import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DiskStorage } from './DiskStorage';

describe('DiskStorage', () => {
  let root: string;
  let directory: string;
  let storage: DiskStorage;
  const baseUrl = 'http://localhost:8889/wallpapers';

  beforeEach(async () => {
    root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'disk-storage-'));
    directory = path.join(root, 'files');
    storage = new DiskStorage(directory, baseUrl);
    await storage.initialize();
  });

  afterEach(async () => {
    await fs.promises.rm(root, { recursive: true, force: true });
  });

  const exists = (file: string) => fs.existsSync(path.join(directory, file));

  it('stores a file and deletes it by its URL', async () => {
    const url = await storage.storeFileBuffer('abc/photo.jpg', Buffer.from('x'), 'image/jpeg');
    expect(url).toBe(`${baseUrl}/abc/photo.jpg`);
    expect(exists('abc/photo.jpg')).toBe(true);
    await storage.deleteFile(url);
    expect(exists('abc/photo.jpg')).toBe(false);
  });

  it('deletes files whose names have spaces and brackets', async () => {
    const url = await storage.storeFileBuffer('abc/my photo (1).jpg', Buffer.from('x'), 'image/jpeg');
    await storage.deleteFile(url);
    expect(exists('abc/my photo (1).jpg')).toBe(false);
  });

  it('deletes files whose names contain percent signs', async () => {
    const url = await storage.storeFileBuffer('abc/100%25 done.png', Buffer.from('x'), 'image/png');
    await storage.deleteFile(url);
    expect(exists('abc/100%25 done.png')).toBe(false);
  });

  it('deletes files with encoded-looking and non-ASCII names', async () => {
    for (const name of ['abc/a%21b%2fc.png', 'abc/café über 写真.jpg']) {
      const url = await storage.storeFileBuffer(name, Buffer.from('x'), 'image/png');
      await storage.deleteFile(url);
      expect(exists(name)).toBe(false);
    }
  });

  it('never deletes outside its directory, whatever the name decodes to', async () => {
    const outside = path.join(root, 'db.sqlite');
    await fs.promises.writeFile(outside, 'database');
    const url = await storage.storeFileBuffer('abc/%2F..%2F..%2Fdb.sqlite', Buffer.from('x'), 'image/png');
    await storage.deleteFile(url);
    expect(fs.existsSync(outside)).toBe(true);
    expect(exists('abc/%2F..%2F..%2Fdb.sqlite')).toBe(false);
  });

  it('reports a missing file like before', async () => {
    await expect(storage.deleteFile(`${baseUrl}/abc/missing.jpg`)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
