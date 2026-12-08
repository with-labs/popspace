const { createFileHandler, deleteFileHandler } = require('@withso/file-upload');
const multer = require('multer');
const path = require('path')

const uploadMiddleware = multer({ limits: { fileSize: 30 * 1024 * 1024, files: 1 } });

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// TODO: export this from shared lib
const SYSTEM_USER_ID = -5000;

/** True for JPEG, PNG and WebP data, recognized by their file signatures. */
const isWallpaperImage = (buffer) => {
  if (!buffer || buffer.length < 12) return false
  const jpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  const png = buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  const webp = buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
  return jpeg || png || webp
}

class Wallpapers {
  constructor(zoo) {
    zoo.loggedInPostEndpoint("/upload_wallpaper", this.handleCreate, [], [
      uploadMiddleware.single('file')
    ])
    zoo.loggedInPostEndpoint("/delete_wallpaper", this.handleDelete, ['wallpaperId'], [])
    zoo.loggedInGetEndpoint("/list_wallpapers", this.handleList, [], [])
    zoo.loggedOutGetEndpoint("/wallpapers/:id/:name", this.handleGet, [], [])
  }

  handleCreate = async (req, res) => {
    if (!req.file) {
      return api.http.fail(req, res, {
        message: "A single file is required",
        errorCode: shared.error.code.INVALID_REQUEST_PARAMETERS
      }, shared.api.http.code.BAD_REQUEST);
    }
    // wallpapers are rendered as CSS backgrounds and thumbnailed with sharp, so only
    // accept the image formats both handle, judged by the file's bytes rather
    // than the type the client claims
    if (!isWallpaperImage(req.file.buffer)) {
      return api.http.fail(req, res, {
        message: "Wallpapers must be JPG, PNG or WebP images",
        errorCode: shared.error.code.INVALID_REQUEST_PARAMETERS
      }, shared.api.http.code.BAD_REQUEST);
    }
    let file
    try {
      file = await lib.wallpapers.create(req.file, req.actor, { category: "userUploads" });
    } catch (err) {
      log.app.warn(`Wallpaper upload by actor ${req.actor.id} could not be processed: ${err.message}`)
      return api.http.fail(req, res, {
        message: "The image could not be processed. It may be damaged.",
        errorCode: shared.error.code.INVALID_REQUEST_PARAMETERS
      }, shared.api.http.code.BAD_REQUEST);
    }
    return api.http.succeed(req, res, { wallpaper: file });
  };
  handleDelete = async (req, res, params) => {
    try {
      await lib.wallpapers.delete(params.wallpaperId, req.actor);
      return api.http.succeed(req, res, {});
    } catch (err) {
      return api.http.fail(req, res, { message: err.message }, err.status || shared.api.http.code.INTERNAL_ERROR);
    }
  };
  handleList = async (req, res) => {
    // select all system wallpapers and wallpapers uploaded by the user,
    // join to the image data to get thumbnails and dominant colors
    const wallpapers = await shared.db.wallpapers.getWallpapersForActor(req.actor.id);
    return api.http.succeed(req, res, { wallpapers });
  }
  handleGet = async (req, res) => {
    const id = req.params.id
    const name = req.params.name
    // wallpapers stay public, but never serve anything outside their directory
    if (!UUID_PATTERN.test(id) || !name || name === '..' || /[\/\\\0]/.test(name)) {
      return res.status(404).end()
    }
    res.sendFile(path.join(id, name), { root: path.resolve(process.env.WALLPAPERS_DIRECTORY) }, (err) => {
      if (err && !res.headersSent) {
        res.status(404).end()
      }
    })
  }
}

module.exports = Wallpapers;
