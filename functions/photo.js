// Photos added in the shop to ERP products are sent to the ERP
// (index.js productPhotoChanged; the ERP's shop pull fetches them).

/**
 * Whether this product change is a new photo the shop's admin gave an ERP
 * product (not a change written by the ERP's own sync).
 * @param {object} before
 * @param {object} after
 * @return {boolean}
 */
function photoForErp(before, after) {
  if (after.erpManaged !== true || !after.erpProductId) return false;
  const url = typeof after.imageUrl === 'string' ? after.imageUrl.trim() : '';
  if (!/^https:\/\//.test(url) || url === before.imageUrl) return false;
  return after.erpSyncedAt === before.erpSyncedAt;
}

module.exports = {photoForErp};
