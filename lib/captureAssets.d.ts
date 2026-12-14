// Metro bundles these file types as local Expo assets.
declare module '*.txt' {
  const asset: number;
  export default asset;
}
declare module '*.html' {
  const asset: number;
  export default asset;
}
