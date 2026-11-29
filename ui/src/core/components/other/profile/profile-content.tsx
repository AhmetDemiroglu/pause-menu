"use client";

import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getProfileByUsername } from "@/api/profile/profile.api";
import type { PublicProfile } from "@/models/profile/profile.model";
import ProfileHeader from "./profile-header";
import ProfileReviews from "./profile-reviews";
import { useAuth } from "@core/hooks/use-auth";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/core/components/ui/tabs";
import { Loader2, LayoutDashboard, MessageSquare, Star, Library, Users } from "lucide-react";
import ProfileLists from "./profile-lists";
import { useI18n } from "@/core/contexts/locale-context";
import ProfileNetwork from "./profile-network";
import ProfileOverview from "./overview/profile-overview";
import ProfilePosts from "./profile-posts";

interface ProfileContentProps {
    username: string;
    /** Sunucuda anonim cekilen profil (page.tsx). Public olmayan profilde null: istemci yetkiyle dener. */
    initialProfile?: PublicProfile | null;
}

export default function ProfileContent({ username, initialProfile = null }: ProfileContentProps) {
    const t = useI18n();
    const { user } = useAuth();
    const queryClient = useQueryClient();

    const {
        data: profile,
        isLoading,
    } = useQuery({
        queryKey: ["profile", username],
        queryFn: () => getProfileByUsername(username),
        enabled: !!username,
        // Sunucudan gelen profil ilk HTML'de cizilir.
        initialData: initialProfile ?? undefined,
    });

    // Sunucu verisi anonimdir: isFollowing/isFollowedBy/engel bilgisi yok. Kimlik cozulunce tazelenir.
    useEffect(() => {
        if (user && initialProfile) {
            queryClient.invalidateQueries({ queryKey: ["profile", username] });
        }
    }, [user, initialProfile, username, queryClient]);

    const isOwnProfile = user?.username === username;

    if (isLoading) {
        return (
            <div className="flex justify-center items-center min-h-[400px]">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
        );
    }

    // Veri varken (sunucudan gelen initialData) arka plan tazelemesinin hatasi icerigi silmez. API Googlebot'a
    // robots ile kapali: tazeleme orada hep duser ve eskiden Google sayfayi hata ekrani olarak goruyordu.
    if (!profile) {
        return (
            <div className="text-center py-10">
                <h2 className="text-xl font-semibold">Profil bulunamadı</h2>
                <p className="text-muted-foreground">Aradığınız kullanıcı mevcut değil veya erişim izniniz yok.</p>
            </div>
        );
    }

    // Engel iliskisi varken sekmeler HIC basilmaz: ProfileHeader zaten kendi icinde
    // maskeli karta duser, ama sekmeler ayri uclardan (stats, activity, favorites,
    // reviews, lists, followers) besleniyordu ve engelleyen kullanicinin butun akisi
    // gorunuyordu. Sunucu tarafi da ayrica kapatildi; bu, arayuz tarafindaki kapi.
    const isBlockRelationship = Boolean(profile.isBlockedByMe || profile.isBlockingMe);
    // Kendi profilinde sekme her zaman var (bos durumda "Gonderi Yayinla"); baskasinda gonderisi yoksa cizilmez.
    const showPosts = isOwnProfile || (profile.postCount ?? 0) > 0;

    if (isBlockRelationship && !isOwnProfile) {
        return (
            <div className="w-full h-full p-5">
                <ProfileHeader profile={profile} isOwnProfile={isOwnProfile} />
            </div>
        );
    }

    return (
        <div className="w-full h-full p-5">
            <div className="space-y-4">
                <ProfileHeader profile={profile} isOwnProfile={isOwnProfile} />
                <Tabs defaultValue="overview" className="w-ful">
                    <TabsList className="w-full flex flex-nowrap overflow-x-auto justify-start border-b bg-transparent p-1 h-14 space-x-0 mb-4 no-scrollbar">
                        {/* 1. GENEL BAKIŞ */}
                        <TabsTrigger
                            value="overview"
                            className="cursor-pointer group relative flex items-center gap-2 h-full rounded-none border-b-2 border-transparent px-6 text-muted-foreground transition-all hover:text-foreground hover:bg-muted/50 data-[state=active]:border-foreground data-[state=active]:text-foreground data-[state=active]:bg-muted/30"
                        >
                            <LayoutDashboard className="h-4 w-4" />
                            <span className="font-semibold">{t("profileTabs.overview")}</span>
                        </TabsTrigger>

                        {/* 2. GÖNDERİLER - sayi sunucudan okuyucunun gorebildigi haliyle geliyor. */}
                        {showPosts && (
                            <TabsTrigger
                                value="posts"
                                className="cursor-pointer group relative flex items-center gap-2 h-full rounded-none border-b-2 border-transparent px-6 text-muted-foreground transition-all hover:text-fuchsia-600 hover:bg-fuchsia-50 dark:hover:bg-fuchsia-950/20 data-[state=active]:border-fuchsia-500 data-[state=active]:text-fuchsia-600 dark:data-[state=active]:text-fuchsia-400 data-[state=active]:bg-fuchsia-50 dark:data-[state=active]:bg-fuchsia-950/30"
                            >
                                <MessageSquare className="h-4 w-4" />
                                <span className="font-semibold">{t("profileTabs.posts")}</span>
                                {(profile.postCount ?? 0) > 0 && (
                                    <span className="ml-1.5 flex h-5 min-w-5 items-center justify-center rounded-md bg-muted px-1.5 text-[11px] font-bold group-data-[state=active]:bg-fuchsia-100 group-data-[state=active]:text-fuchsia-700 dark:group-data-[state=active]:bg-fuchsia-900/40 dark:group-data-[state=active]:text-fuchsia-300">
                                        {profile.postCount}
                                    </span>
                                )}
                            </TabsTrigger>
                        )}

                        {/* 3. İNCELEMELER */}
                        <TabsTrigger
                            value="reviews"
                            className="cursor-pointer group relative flex items-center gap-2 h-full rounded-none border-b-2 border-transparent px-6 text-muted-foreground transition-all hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/20 data-[state=active]:border-amber-500 data-[state=active]:text-amber-600 dark:data-[state=active]:text-amber-400 data-[state=active]:bg-amber-50 dark:data-[state=active]:bg-amber-950/30"
                        >
                            <Star className="h-4 w-4 group-data-[state=active]:fill-current transition-colors" />
                            <span className="font-semibold">{t("profileTabs.reviews")}</span>
                            {(profile.reviewCount || 0) > 0 && (
                                <span className="ml-1.5 flex h-5 min-w-5 items-center justify-center rounded-md bg-muted px-1.5 text-[11px] font-bold group-data-[state=active]:bg-amber-100 group-data-[state=active]:text-amber-700 dark:group-data-[state=active]:bg-amber-900/40 dark:group-data-[state=active]:text-amber-300">
                                    {profile.reviewCount}
                                </span>
                            )}
                        </TabsTrigger>

                        {/* 4. LİSTELER */}
                        <TabsTrigger
                            value="lists"
                            className="cursor-pointer group relative flex items-center gap-2 h-full rounded-none border-b-2 border-transparent px-6 text-muted-foreground transition-all hover:text-pink-600 hover:bg-pink-50 dark:hover:bg-pink-950/20 data-[state=active]:border-pink-500 data-[state=active]:text-pink-600 dark:data-[state=active]:text-pink-400 data-[state=active]:bg-pink-50 dark:data-[state=active]:bg-pink-950/30"
                        >
                            <Library className="h-4 w-4" />
                            <span className="font-semibold">{t("profileTabs.lists")}</span>
                            {(profile.listCount || 0) > 0 && (
                                <span className="ml-1.5 flex h-5 min-w-5 items-center justify-center rounded-md bg-muted px-1.5 text-[11px] font-bold group-data-[state=active]:bg-pink-100 group-data-[state=active]:text-pink-700 dark:group-data-[state=active]:bg-pink-900/40 dark:group-data-[state=active]:text-pink-300">
                                    {profile.listCount}
                                </span>
                            )}
                        </TabsTrigger>

                        {/* 5. AĞ */}
                        <TabsTrigger
                            value="network"
                            className="cursor-pointer group relative flex items-center gap-2 h-full rounded-none border-b-2 border-transparent px-6 text-muted-foreground transition-all hover:text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950/20 data-[state=active]:border-purple-500 data-[state=active]:text-purple-600 dark:data-[state=active]:text-purple-400 data-[state=active]:bg-purple-50 dark:data-[state=active]:bg-purple-950/30"
                        >
                            <Users className="h-4 w-4" />
                            <span className="font-semibold">{t("profileTabs.network")}</span>
                        </TabsTrigger>
                    </TabsList>

                    {/* --- İÇERİKLER --- */}
                    <TabsContent value="overview" className="mt-0 mb-1 animate-in fade-in-50 duration-300">
                        <ProfileOverview username={profile.username} />
                    </TabsContent>

                    {showPosts && (
                        <TabsContent value="posts" className="mt-0 mb-1 animate-in fade-in-50 slide-in-from-bottom-2 duration-300">
                            <ProfilePosts username={profile.username} isOwnProfile={isOwnProfile} />
                        </TabsContent>
                    )}

                    <TabsContent value="reviews" className="mt-0 mb-1 animate-in fade-in-50 slide-in-from-bottom-2 duration-300">
                        <ProfileReviews username={profile.username} />
                    </TabsContent>

                    <TabsContent value="lists" className="mt-0 mb-1 animate-in fade-in-50 slide-in-from-bottom-2 duration-300">
                        <ProfileLists username={profile.username} />
                    </TabsContent>

                    <TabsContent value="network" className="mt-0 animate-in fade-in-50 slide-in-from-bottom-2 duration-300">
                        <ProfileNetwork username={profile.username} />
                    </TabsContent>
                </Tabs>
            </div>
        </div>
    );
}