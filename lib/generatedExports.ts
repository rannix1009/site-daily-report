import { Directory, File, Paths } from 'expo-file-system';

export function persistGeneratedPdf(sourceUri: string, filename: string) {
  const directory = new Directory(Paths.document, 'generatedReports',
    Date.now() + '-' + Math.random().toString(36).slice(2));
  directory.create({ intermediates: true });
  const target = new File(directory, filename);
  new File(sourceUri).copy(target);
  return { filename, uri: target.uri };
}
