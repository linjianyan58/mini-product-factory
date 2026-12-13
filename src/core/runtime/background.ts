export function imageSource(value: string): string {
  return /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[a-z0-9+/]+={0,2}$/i.test(value) ? value : ''
}

export function backgroundForViewport(
  theme: { backgroundImage: string; mobileBackgroundImage?: string },
  isPortrait: boolean,
): string {
  const desktop = imageSource(theme.backgroundImage || '')
  const mobile = imageSource(theme.mobileBackgroundImage || '')
  return isPortrait ? (mobile || desktop) : (desktop || mobile)
}
