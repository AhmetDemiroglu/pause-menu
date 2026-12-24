"use client"

import * as React from "react"
import * as AvatarPrimitive from "@radix-ui/react-avatar"

import imageLoader from "@/core/lib/image-loader"
import { cn } from "@/core/lib/utils"

function Avatar({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Root>) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn(
        "relative flex size-8 shrink-0 overflow-hidden rounded-full",
        className
      )}
      {...props}
    />
  )
}

/**
 * Avatar dogrudan kaynagindan iner, sunucuda yeniden islenmez (gerekce core/lib/image-loader.ts).
 * Yuklenen profil fotografi PhotoService'te kucultulup WebP'ye cevriliyor. Bu kuraldan once yuklenmis
 * eski JPG'ler oldugu gibi iner (olculen iki dosya 247 ve 282 KB).
 * RAWG gibi boyut sunan kaynaklarda yukleyici kucuk surumu ister.
 */
const isRemote = (src: unknown): src is string =>
  typeof src === "string" && (src.startsWith("https://") || src.startsWith("http://"))

function AvatarImage({
  className,
  src,
  size = 64,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Image> & { size?: number }) {
  // srcSet bilerek KULLANILMIYOR. Radix yükleme durumunu `new window.Image()` ile `src`
  // üzerinden yokluyor; srcSet verildiğinde tarayıcı ayrıca 2x girdiyi çekiyor ve her avatar
  // iki kez iniyordu (ölçüldü: 10 avatar -> 20 istek). Bunun yerine tek adres veriliyor.
  const sizedSrc = React.useMemo(
    () => (isRemote(src) ? imageLoader({ src, width: size * 2 }) : src),
    [src, size]
  )

  return (
    <AvatarPrimitive.Image
      data-slot="avatar-image"
      className={cn("aspect-square size-full", className)}
      src={sizedSrc}
      {...props}
    />
  )
}

function AvatarFallback({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Fallback>) {
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn(
        "bg-muted flex size-full items-center justify-center rounded-full",
        className
      )}
      {...props}
    />
  )
}

export { Avatar, AvatarImage, AvatarFallback }
