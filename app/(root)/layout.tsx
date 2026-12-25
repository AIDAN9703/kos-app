import Navigation from "@/shared/components/layouts/Navigation";
import { ReactNode } from "react";
import Footer from "@/shared/components/layouts/Footer";
import { getPlaces } from "@/features/search/places.data";
import { QueryProvider } from "@/shared/lib/providers/QueryProvider";

interface LayoutProps {
  children: ReactNode;
}

const Layout = async ({ children }: LayoutProps) => {
  // No session here: the header reads it in the browser, so the public pages stay static.
  const places = await getPlaces();

  return (
    <>
      <Navigation places={places} />
      <QueryProvider>
        <main>{children}</main>
      </QueryProvider>
      <Footer places={places} />
    </>
  );
};

export default Layout;
