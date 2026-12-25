import type { ComponentProps } from "react";
import { StyleSheet, View } from "react-native";
import { HoldMenuHost } from "@/nav/HoldMenu";
import { Tabs } from "expo-router";
import { bottomBarDestinations, DESTINATIONS } from "@hypefy/core/navigation";
import { TopBar } from "@/TopBar";
import { BottomBar } from "@/nav/BottomBar";
import { ENTRANCES } from "@/motion/figures";
import { ease } from "@/motion/play";
import { palette } from "@/theme";

/**
 * The app's navigation, built from the same list the web reads.
 *
 * `@hypefy/core/navigation` exists precisely for this. It was written in
 * Phase 4a, when the desktop rail made the web's navigation two copies of
 * one list, and the comment at the top of it says both the rail and the
 * Expo client would read it. This is that client.
 *
 * The consequence worth stating: adding a destination is now ONE edit in
 * core, and the phone bar, the desktop rail and this bar all gain it. The
 * failure it prevents is the quiet one — a destination added to a list the
 * other client cannot see, so one platform silently offers less than the
 * other and nobody notices until a user asks where something went.
 *
 * Ordering comes from the array, not from the filenames. expo-router orders
 * tabs by the order the <Tabs.Screen> children are declared, so the bar
 * reads Home, Shots, Messages, Profile because core says so.
 */

/** `/home` -> `home`, which is the route file's name. */
function routeName(href: string): string {
  return href.replace(/^\//, "");
}

/**
 * Destinations that are routable but NOT in the bar.
 *
 * Discover is the live one: it has never had a tab, and on the phone it is
 * reached by the compass in the top bar or by swiping right from Home. It
 * still needs a route, so it is registered here, and BottomBar, which draws
 * its own list, leaves it out. Not with `href: null`: expo-router 58 sends a
 * focused tab hidden that way straight back to the first visible one, so
 * Discover opened and bounced to Home.
 */
const OFF_BAR = DESTINATIONS.filter((d) => !d.bottomBar && d.href === "/discover");

type SceneStyle = NonNullable<NonNullable<Exclude<ComponentProps<typeof Tabs>["screenOptions"], (...args: never[]) => unknown>>["sceneStyleInterpolator"]>;

/** `progress` is 0 for the open tab and -1 or 1 for one to its left or right. */
const pageEnter: SceneStyle = ({ current }) => ({
  sceneStyle: {
    opacity: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [0, 1, 0] }),
    transform: [{ translateY: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [ENTRANCES.page.from.y, 0, ENTRANCES.page.from.y] }) }],
  },
});

export default function TabsLayout() {
  const bar = bottomBarDestinations();

  return (
    <View style={styles.root}>
    <Tabs
      /*
       * The bar itself is the web's BottomNav, drawn by BottomBar in the
       * web's order (Home, Messages, +, Shots, your photo) with no labels.
       * The screens below are still registered from core's list, which is
       * what makes them routes; BottomBar decides how the bar looks.
       */
      tabBar={(props) => <BottomBar {...props} />}
      screenOptions={{
        /*
         * A custom `header` rather than a title and `headerShown`. React
         * Navigation renders what this returns verbatim and applies no
         * safe-area padding of its own, which is what we want — TopBar
         * reads the inset itself and adds it to the token height, the same
         * sum the web writes as calc(var(--top-bar-h) + var(--sat)).
         * Letting the navigator pad too would inset it twice.
         */
        headerShown: true,
        header: () => <TopBar />,
        sceneStyle: { backgroundColor: palette.background },
        /*
         * The web's page-enter (app/(app)/template.tsx): a page fades up 8px
         * as its tab opens. The one being left is simply gone, as there.
         */
        transitionSpec: { animation: "timing", config: { duration: ENTRANCES.page.ms, easing: ease(ENTRANCES.page.curve) } },
        sceneStyleInterpolator: pageEnter,
      }}
    >
      {bar.map((d) => (
        <Tabs.Screen
          key={d.href}
          name={routeName(d.href)}
          options={{
            title: d.label,
            tabBarAccessibilityLabel: d.label,
            /*
             * Shots is full-bleed video and takes the whole screen, as it
             * does on the web. A chrome bar sitting over it would cover
             * the top of every clip.
             *
             * Messages draws its own bar, the web's MessagesHeader (the
             * big "Messages" title and the new-chat squircle), so Home's
             * "Hypefy." bar is not stacked on top of it. Your profile has
             * no bar on the web at all: its banner is the top of the page.
             */
            headerShown: d.href !== "/shots" && d.href !== "/messages" && d.href !== "/profile",
            /*
             * Not on Shots. Android draws a playing video on a surface of its
             * own that ignores opacity, so the words would fade over a clip
             * that did not.
             */
            ...(d.href === "/shots" ? { animation: "none" as const, sceneStyleInterpolator: undefined } : {}),
          }}
        />
      ))}

      {/*
        * Creating is an ACTION, not a place: it is deliberately not in
        * @hypefy/core's DESTINATIONS, and the web's bar renders a button
        * between its nav items for the same reason.
        *
        * The route exists so the navigator has something to attach the
        * button to, and redirects — the button pushes /create itself, so
        * this is only reached if something navigates to the slot
        * directly, and landing on a blank tab would be worse.
        */}
      <Tabs.Screen
        name="create-slot"
        options={{
          // Off the bar: BottomBar draws the create button itself.
          href: null,
          // No header: the slot is never displayed, and a header flashing
          // during a redirect is visible.
          headerShown: false,
        }}
      />

      {OFF_BAR.map((d) => (
        // No Home bar: Discover draws the web's PageHeader (a back arrow and
        // its title), because it is somewhere you go, not a tab.
        <Tabs.Screen key={d.href} name={routeName(d.href)} options={{ headerShown: false }} />
      ))}
    </Tabs>
      {/* A hold on the bar raises its menu over everything (nav/HoldMenu). */}
      <HoldMenuHost />
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
