/** @param {{ description: string, errors: string[] }[]} installations */
export function descriptionForInstallations(installations) {
  return (installations.find((entry) => !entry.errors.length && entry.description)
    ?? installations.find((entry) => entry.description))?.description || '';
}
