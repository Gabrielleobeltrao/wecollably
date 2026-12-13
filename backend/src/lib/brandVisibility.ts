/** Mongo filter for brands that may be discovered by Creator accounts. */
export function creatorVisibleBrandFilter() {
  return {
    $or: [
      { creatorDirectoryVisibilityOverride: true },
      {
        $and: [
          { creatorDirectoryVisibilityOverride: { $in: [null] } },
          { sourceWorkspaceVisible: { $ne: false } },
        ],
      },
    ],
  }
}

/** Mongo filter for brands hidden from the Creator directory. */
export function creatorHiddenBrandFilter() {
  return {
    $or: [
      { creatorDirectoryVisibilityOverride: false },
      {
        $and: [
          { creatorDirectoryVisibilityOverride: { $in: [null] } },
          { sourceWorkspaceVisible: false },
        ],
      },
    ],
  }
}

