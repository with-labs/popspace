const { FileManager, DiskStorage } = require('@withso/file-upload');
const path = require('path');

/**
 * @type {import('@withso/file-upload').MetadataStorage}
 */
const metadataStorage = {
  /**
   * @param {import('@withso/file-upload').WithFile} file
   */
  createFileMetadata: async (file, actor, options = {}) => {
    const category = options.category || 'userUploads';
    const artistName = options.artistName || null;
    const record = await shared.db.prisma.wallpaper.create({
      data: {
        name: file.name,
        url: file.url,
        mimetype: file.mimetype,
        creatorId: actor.id,
        category,
        artistName,
        thumbnailUrl: file.imageData.thumbnailUrl,
        dominantColor: file.imageData.dominantColor
      }
    })
    return record
  },

  /**
   * @param {string|number} wallpaperId
   */
  deleteFileMetadata: async (wallpaperId, actor) => {
    const file = await findOwnWallpaper(wallpaperId, actor)
    return shared.db.prisma.wallpaper.delete({ where: { id: file.id } })
  },

  /**
   * FileManager.delete reads this before it removes any stored file, so the
   * owner check happens here: nobody can delete another user's wallpaper files.
   * @param {string|number} wallpaperId
   */
  getFileMetadata: async (wallpaperId, actor) => {
    const file = await findOwnWallpaper(wallpaperId, actor)
    // FileManager expects the thumbnail under imageData, so it is deleted too
    return { ...file, imageData: file.thumbnailUrl ? { thumbnailUrl: file.thumbnailUrl, dominantColor: file.dominantColor } : null }
  }
}

const httpError = (message, status) => {
  const err = new Error(message)
  err.status = status
  return err
}

/** The wallpaper with this id, if the actor uploaded it; throws 404 or 403 otherwise. */
const findOwnWallpaper = async (wallpaperId, actor) => {
  const id = Number(wallpaperId)
  if (!Number.isSafeInteger(id)) throw httpError('The wallpaper does not exist', 404)
  const file = await shared.db.prisma.wallpaper.findUnique({ where: { id } })
  if (!file) throw httpError('The wallpaper does not exist', 404)
  if (!actor || file.creatorId !== actor.id) throw httpError('Only the creator of a wallpaper can delete it', 403)
  return file
}

const wallpaperManager = new FileManager({
  metadataStorage,
  storage: new DiskStorage(process.env.WALLPAPERS_DIRECTORY, process.env.PUBLIC_URL + '/wallpapers'),
});
wallpaperManager.initialize()

module.exports = wallpaperManager;
