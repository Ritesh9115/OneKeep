// Pure helper to group flat story items by creator without pulling StoryViewerModal UI into initial chunks.
export function groupStoriesByCreator(storiesList = []) {
  const groups = new Map();

  for (const story of storiesList) {
    const creatorId =
      story.authorVendorId ||
      story.authorVendor?.id ||
      story.authorUserId ||
      story.authorUser?.id ||
      story.vendorId ||
      story.handle ||
      story.name ||
      `creator_${story.id}`;

    const creatorName =
      story.authorVendor?.tradeName ||
      story.authorVendor?.name ||
      story.authorUser?.fullName ||
      story.authorUser?.displayName ||
      story.name ||
      story.handle ||
      'Neighbor';

    const creatorAvatar =
      story.authorVendor?.logoUrl ||
      story.authorUser?.avatarUrl ||
      story.avatar ||
      null;

    if (!groups.has(creatorId)) {
      groups.set(creatorId, {
        creatorId,
        creatorName,
        creatorAvatar,
        stories: [],
      });
    }

    groups.get(creatorId).stories.push(story);
  }

  return Array.from(groups.values());
}
