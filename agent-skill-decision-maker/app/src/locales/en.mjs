export const locale = 'en';

const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
const numbers = new Intl.NumberFormat(locale);
const lists = new Intl.ListFormat(locale);

/** @param {number} count @param {string} noun */
function counted(count, noun) {
  return `${numbers.format(count)} ${noun}${count === 1 ? '' : 's'}`;
}

export const copy = {
  app: {
    name: 'agent-skill-decision-maker',
    desktopLibrary: 'Skill library',
    description: 'Import and manage Agent Skills on this computer.',
    brand: 'This is my house',
    subtitle: 'Your trusted Skill management assistant.',
    localOnly: 'Showing Skills in each tool’s local directory.',
  },
  connection: { connected: 'Running locally', connecting: 'Connecting…', offline: 'Disconnected' },
  appearance: { label: 'Appearance', light: 'Light', dark: 'Dark', system: 'Use system setting' },
  language: { label: 'Interface language', name: 'English', shortName: 'EN' },
  history: {
    installed: 'Installed', history: 'Uninstall history', storage: 'Local history directory',
    search: 'Search uninstall history', placeholder: 'Search names, agents or paths',
    toolFilter: 'Filter history by agent', refresh: 'Refresh uninstall history', retry: 'Try again',
    loading: 'Reading uninstall history…', empty: 'No uninstall records yet',
    emptyHint: 'Skills you uninstall here will appear with their original installation paths.',
    /** @param {number} count */
    legacySkipped: (count) => `Automatic restore is unavailable for ${counted(count, 'older backup')} with an unconfirmed origin.`,
    noMatches: 'No matching uninstall records', clearFilters: 'Clear filters',
    skill: 'Skill and original path', agent: 'Original agent', removedAt: 'Uninstalled', state: 'Status',
    status: { available: 'Ready to restore', restored: 'Restored', occupied: 'Path occupied', missing: 'Backup missing', unavailable: 'Unavailable' },
    /** @param {string} names */
    sharedWith: (names) => `Shared with ${names}`,
    restore: 'Restore', review: 'Review selection', clear: 'Clear selection',
    edit: 'Edit', finishEditing: 'Done editing', clearRecords: 'Clear records',
    /** @param {number} count */
    batchRestore: (count) => `Restore selected (${numbers.format(count)})`,
    selectPage: 'Select all records on this page',
    clearTitle: 'Clear records and backups?',
    clearHint: 'This permanently deletes the selected history records and their remaining backups. Installed Skills stay in place.',
    /** @param {number} count */
    confirmClear: (count) => `Permanently clear ${counted(count, 'record')}`,
    clearing: 'Clearing…', clearResults: 'Clear results', cleared: 'Cleared',
    /** @param {number} cleared @param {number} total */
    clearSummary: (cleared, total) => `Confirmed ${numbers.format(cleared)} of ${counted(total, 'record')} cleared.`,
    clearUnknown: 'Result unconfirmed. Refresh uninstall history to check this record.',
    /** @param {string} name @param {string} tool */
    selectRecord: (name, tool) => `Select ${name} from ${tool}`,
    /** @param {number} count */
    selected: (count) => `${counted(count, 'record')} selected`,
    reviewTitle: 'Review restore destinations',
    chooseVersion: 'Several backups share a destination. Choose the uninstall date to restore for each shared path.',
    partialHistory: 'Some records or backup folders could not be read. Check the local history directory and its permissions.',
    reviewHint: 'Each backup returns to the original agent directory shown below.',
    /** @param {number} count */
    confirm: (count) => `Restore ${counted(count, 'installation')}`,
    restoring: 'Restoring…', results: 'Restore results',
    /** @param {number} restored @param {number} total */
    summary: (restored, total) => `Restored ${numbers.format(restored)} of ${counted(total, 'installation')}.`,
    failed: 'Restore failed', unknown: 'Result unconfirmed. Refresh the history to check this installation.',
  },
  common: {
    cancel: 'Cancel',
    close: 'Close',
    importSkill: 'import skill',
    skillFile: 'SKILL.md',
    /** @param {string} value */
    version: (value) => `v${value}`,
  },
  tools: {
    heading: 'agent tool',
    workspace: 'agent skill workpsace',
    workspaceDescription: 'Select a tool to view Skills in its local directory.',
    filter: 'Filter by agent tool',
    all: 'All tools',
    unavailable: 'Directory unavailable',
    scanIssues: 'Some tool directories could not be read',
    /** @param {string} tool @param {string} message */
    scanIssue: (tool, message) => `${tool} — ${message}`,
    /** @param {number} count */
    count: (count) => counted(count, 'tool'),
    /** @param {number} count */
    skillCount: (count) => counted(count, 'Skill'),
  },
  pagination: {
    label: 'Skill list pagination',
    historyLabel: 'Uninstall history pagination',
    perPageHistory: 'Records per page',
    /** @param {number} first @param {number} last @param {number} total */
    historyRange: (first, last, total) => `${numbers.format(first)}–${numbers.format(last)} of ${counted(total, 'record')}`,
    perPage: 'Skills per page',
    previous: 'Previous page',
    next: 'Next page',
    invalidSize: 'Enter a positive whole number.',
    /** @param {number} first @param {number} last @param {number} total */
    range: (first, last, total) => `${numbers.format(first)}–${numbers.format(last)} of ${counted(total, 'Skill')}`,
    /** @param {number} page @param {number} pages */
    position: (page, pages) => `Page ${numbers.format(page)} of ${numbers.format(pages)}`,
  },
  library: {
    heading: 'Installed Skills',
    search: 'Search Skills',
    placeholder: 'Search by name or purpose',
    clear: 'Clear search',
    searchShortcut: { mac: '⌘ K', other: 'Ctrl K' },
    refresh: 'Refresh local Skills',
    reconnect: 'Reconnect',
    nameColumn: 'Name and description',
    toolsColumn: 'Agent tools',
    noDescription: 'No description available.',
    loading: 'Reading local Skills…',
    offline: 'The local server is disconnected',
    noMatches: 'No matching Skills',
    empty: 'No Skills installed',
    /** @param {string} tool */
    emptyTool: (tool) => `No Skills installed in ${tool}`,
    searchHint: 'Try a different search or choose another agent tool.',
    importHint: 'Import a ZIP file or a local Skill folder to get started.',
    /** @param {string} name */
    viewSkill: (name) => `View ${name}`,
    /** @param {string[]} tools */
    installedIn: (tools) => `Installed in ${lists.format(tools)}`,
    /** @param {number} count */
    resultCount: (count) => counted(count, 'result'),
    /** @param {number} count */
    extraTools: (count) => `+${numbers.format(count)}`,
  },
  detail: {
    heading: 'Skill details',
    empty: 'Select a Skill to see its installation and instructions.',
    back: 'Back to list',
    view: 'Detail view',
    installation: 'Installation',
    switchInstallation: 'Switch installation',
    scope: { native: 'Installed', builtin: 'Built-in' },
    symlink: 'Symlink',
    copyPath: 'Copy installation path',
    /** @param {string} date */
    modified: (date) => `Last modified ${dates.format(new Date(date))}`,
    formatWarning: 'Format issues',
    /** @param {string} tool */
    readingTool: (tool) => `Reading from ${tool}…`,
    /** @param {string} tool */
    toolReadFailed: (tool) => `Could not read from ${tool}`,
    retrySource: 'Read SKILL.md again',
    sourceEmpty: 'No readable SKILL.md at this location.',
    sourceFailed: 'Could not read SKILL.md.',
    sourceLoading: 'Reading SKILL.md…',
    edit: 'Edit instructions',
    uninstall: 'Uninstall',
  },
  import: {
    chooseSource: 'Choose a source to validate its SKILL.md.',
    chooseTargets: 'Choose the agent tools to install into.',
    sourceLabel: 'File source',
    modes: { zip: 'ZIP file', folder: 'Local folder', path: 'Enter path' },
    pathLabel: 'Local path',
    pathExample: '~/Downloads/my-skill',
    pathHint: 'Enter the path to a ZIP file or a folder containing SKILL.md.',
    selectZip: 'Choose a ZIP file',
    selectFolder: 'Choose a Skill folder',
    replaceZip: 'Click to choose a different file',
    /** @param {number} count */
    replaceFolder: (count) => `${counted(count, 'file')}. Click to choose a different folder.`,
    dropZip: 'You can also drag a ZIP file here.',
    folderHint: 'Choose a folder containing SKILL.md.',
    invalidZipSelection: 'Choose a single .zip file.',
    uploadLimit: 'The upload exceeds 32 MiB. Enter the local path for larger folders.',
    /** @param {number} count */
    validated: (count) => `${counted(count, 'Skill')} passed validation`,
    installTo: 'Install into',
    /** @param {number} count */
    installCount: (count) => `Install into ${counted(count, 'tool')}`,
    back: 'Choose another source',
    installing: 'Installing…',
    validating: 'Validating…',
    validate: 'Validate source',
  },
  edit: {
    title: 'Edit SKILL.md',
    linked: 'Saving creates an independent copy for this tool.',
    content: 'SKILL.md content',
    save: 'Save changes',
    saving: 'Saving…',
  },
  bulk: {
    enter: 'Batch uninstall',
    selectPage: 'Select all',
    cancel: 'Exit selection',
    readOnly: 'Read-only',
    /** @param {string} name */
    selectSkill: (name) => `Select ${name}`,
    /** @param {number} count */
    selected: (count) => `${counted(count, 'installation')} selected`,
    review: 'Review selection',
    instructions: 'Choose the installations to move to a local backup.',
    /** @param {number} count */
    confirm: (count) => `Uninstall ${counted(count, 'installation')}`,
    /** @param {number} completed @param {number} total */
    progress: (completed, total) => `Processed ${numbers.format(completed)} of ${counted(total, 'installation')}`,
    results: 'Uninstall results',
    /** @param {number} removed @param {number} errors */
    summary: (removed, errors) => errors
      ? `${counted(removed, 'installation')} uninstalled. ${counted(errors, 'error')}.`
      : `${counted(removed, 'installation')} uninstalled.`,
    backup: 'Backup',
    done: 'Done',
  },
  remove: {
    title: 'Uninstall Skill',
    /** @param {string} name @param {string} tool */
    confirm: (name, tool) => `Uninstall ${name} from ${tool}? Its directory will move to a local backup.`,
    removing: 'Uninstalling…',
  },
  feedback: {
    dismiss: 'Dismiss notification',
    refreshFailed: 'Refresh failed',
    copiedPath: 'Path copied',
    copyFailed: 'Could not access the clipboard',
    /** @param {number} count */
    imported: (count) => `Imported ${counted(count, 'Skill')}`,
    /** @param {string[]} tools */
    installedIn: (tools) => lists.format(tools),
    saved: 'Instructions saved',
    /** @param {string} path */
    linkBackup: (path) => `Original symlink backed up to ${path}`,
    removed: 'Skill uninstalled',
    /** @param {string} path */
    backup: (path) => `Backed up to ${path}`,
  },
  errors: {
    offline: 'Could not reach the local server. Make sure Skill Dock is running.',
    retry: 'The operation failed. Try again.',
  },
};

// Diagnostics are also used by the CLI and the local API.
export const diagnostics = {
  permissionDenied: 'Could not access or write to this directory. Check its permissions and try again.',
  diskFull: 'The disk is full. Free up space and try again.',
  filesystem: 'The operation could not finish. Check that the files still exist, then refresh and try again.',
  symlinkMissing: 'The symlink target does not exist.',
  atPath: (message, path) => `${message} (${path})`,
  parseSettings: 'Could not read CC Switch settings. Using environment variables and default directories.',
  invalidOmpProfile: 'The Oh My Pi profile name is invalid. Check OMP_PROFILE or PI_PROFILE.',
  specifyTool: 'Specify an agent tool.',
  unsupportedTool: (tool) => `${tool} is outside the CC Switch v4.0.40 Skill sync targets.`,
  unknownTool: (tool) => `Unknown agent tool “${tool}”. Use tools to list available targets.`,
  invalidLocalPath: 'Enter a valid local file or directory path.',
  mutationBusy: 'An install, edit, or uninstall is in progress. Try again when it finishes.',
  alreadyInstalled: (path) => `“${path}” already exists. Deselect this tool or manage the existing copy in Skill details.`,
  chooseTool: 'Choose at least one agent tool.',
  invalidToolDirectory: (tool) => `Correct the installation directory for ${tool} first.`,
  partialInstall: 'Some directories could not be rolled back. Check the listed locations.',
  installationMissing: 'This installation is gone. Refresh the Skill list.',
  readOnly: 'This location is read-only. Choose a local installation for this tool.',
  sourceStale: 'SKILL.md was changed elsewhere. Refresh the details and try again.',
  installationStale: 'The installation location changed. Refresh the details and try again.',
  linkStale: 'The symlink target changed. Refresh the details and try again.',
  backupInvalid: 'The backup location must be a writable directory.',
  historyNotFound: 'No matching uninstall record was found. Refresh the history.',
  historyOccupied: 'The original location is occupied. Move the existing copy before restoring.',
  historyMissing: 'The saved backup could not be found at its recorded location.',
  historyRestored: 'This uninstall record has already been restored.',
  historyIndexPending: 'The move completed. History will verify its status using the saved record and file location.',
  historyUnavailable: 'Check the original agent directory, backup, and linked source before restoring.',
  historyClearUnsafe: 'The backup folder or its contents have changed. Check the recorded backup before clearing it.',
  partialEdit: 'The installation could not be restored. Check the backup location.',
  editInvalid: 'The edited Skill did not pass format validation.',
  textRequired: 'SKILL.md must be UTF-8 text, at most 1 MiB.',
  frontmatterRequired: 'Start SKILL.md with YAML frontmatter enclosed by two --- lines.',
  yamlInvalid: 'YAML frontmatter must be a valid mapping with unique keys.',
  nameInvalid: 'Use 1–64 lowercase letters, digits, or single hyphens in name. Start and end with a letter or digit.',
  nameMismatch: (name, directory) => `The name “${name}” must match its directory name “${directory}”.`,
  descriptionInvalid: 'description must be a nonempty string of 1–1024 characters.',
  compatibilityInvalid: 'compatibility must be a nonempty string of 1–500 characters.',
  licenseInvalid: 'license must be a string.',
  allowedToolsInvalid: 'allowed-tools must be a string.',
  metadataInvalid: 'metadata keys and values must be strings.',
  bodyRequired: 'Add Markdown instructions after the YAML frontmatter.',
  regularFileRequired: 'SKILL.md must be a regular file, at most 1 MiB.',
  sourceChanged: 'SKILL.md changed while being read. Refresh and try again.',
  utf8Required: 'SKILL.md must use UTF-8 encoding.',
  unsupportedEntry: (path) => `The package contains an unsupported path “${path}”.`,
  entryLimit: 'Import up to 5,000 entries at a time.',
  expandedSizeLimit: 'The extracted content exceeds 128 MiB. Use a smaller Skill package.',
  entryConflict: (path) => `The package contains a duplicate or conflicting path “${path}”.`,
  invalidSkill: (name) => `“${name}” did not pass format validation.`,
  skillFileMissing: 'Could not find SKILL.md. Choose a Skill folder or ZIP containing it.',
  duplicateSkill: (name) => `An import package can contain only one copy of “${name}”.`,
  invalidZip: 'Could not read the ZIP file. Use a valid, unencrypted ZIP.',
  zipSizeLimit: 'ZIP files can be up to 32 MiB.',
  zipEntryLimit: 'A ZIP file can contain up to 5,000 entries.',
  invalidZipEntry: (path) => `“${path}” is encrypted or is an unsupported ZIP entry.`,
  rootSkillFileMissing: 'The root of the selected folder must contain SKILL.md.',
  invalidFolderEntry: (path) => `“${path}” is an unsupported entry. Choose a folder with regular files and subfolders.`,
  sourceNotFound: (path) => `Could not find “${path}”. Check the local path.`,
  invalidSourcePath: 'Choose a .zip file or a local folder containing SKILL.md.',
  zipChanged: 'The ZIP file changed while being read. Select it again.',
  folderUnreadable: 'Could not read the selected folder. Choose a Skill folder again.',
  localOnly: 'Open Skill Dock at the local address shown in the server terminal.',
  localActionOnly: 'Complete this action on the local Skill Dock page.',
  previewLimit: 'Too many imports are waiting for confirmation. Close other import dialogs and try again.',
  folderUploadFailed: 'The folder upload failed. Choose the Skill folder again.',
  invalidSource: 'Choose a ZIP file or a local Skill folder.',
  previewExpired: 'The import preview expired. Validate the source again.',
  importBusy: 'These Skills are already being installed. Wait for the import to finish.',
  actionMissing: 'This action is unavailable.',
  uploadSizeLimit: 'ZIP and folder uploads can be up to 32 MiB.',
  invalidRequest: 'The request has an invalid format. Refresh the page and try again.',
  buildRequired: 'Run npm run build in the Skill directory first.',
};
