"use client";

import { useState, useCallback } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselApi,
} from "@/shared/components/ui/carousel";
import type { Place } from "@/features/search/lib/places";

/** The Explore Destinations carousel: a tile for each place, opening its search (LocationsSection picks them). */
export default function LocationsCarousel({ places }: { places: Place[] }) {
  const prefersReducedMotion = useReducedMotion();
  const [api, setApi] = useState<CarouselApi>();

  const prevSlide = useCallback(() => api?.scrollPrev(), [api]);
  const nextSlide = useCallback(() => api?.scrollNext(), [api]);

  return (
    <section className="py-10 sm:py-16">
      <div className="w-full">
        {/* Header */}
        <motion.div
          initial={prefersReducedMotion ? {} : { opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="flex items-end justify-between mb-4"
        >
          <div>
            <h2 className="text-2xl sm:text-4xl font-bold text-primary leading-tight">
              Explore Destinations
            </h2>
            <p className="text-foreground text-sm sm:text-base font-light max-w-md">
              Book a private charter in one of our main locations
            </p>
          </div>

          <div className="hidden sm:flex items-center gap-2">
            <button
              onClick={prevSlide}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-light-main transition-colors hover:bg-slate-200"
              aria-label="Previous locations"
            >
              <ChevronLeft className="h-4 w-4 text-primary" />
            </button>
            <button
              onClick={nextSlide}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-light-main transition-colors hover:bg-slate-200"
              aria-label="Next locations"
            >
              <ChevronRight className="h-4 w-4 text-primary" />
            </button>
          </div>
        </motion.div>

        {/* Carousel */}
        <Carousel
          setApi={setApi}
          opts={{ align: "start", loop: true }}
          className="w-full"
          aria-label="Available locations"
        >
          <CarouselContent className="-ml-3 sm:-ml-4">
            {places.map((place, index) => (
              <CarouselItem
                key={place.href}
                className="max-w-[200px] basis-[200px] pl-3 sm:max-w-[230px] sm:basis-[230px] sm:pl-4 md:max-w-[250px] md:basis-[250px]"
              >
                <motion.div
                  initial={prefersReducedMotion ? {} : { opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: Math.min(index * 0.08, 0.4), duration: 0.5 }}
                >
                  {/* Same card grammar as BoatListingCard: rounded image,
                      text below — no overlay. */}
                  <Link href={place.href} className="group block">
                    {/* 3:2 like BoatListingCard (and Boatsetter's destination
                        tiles) — shorter than the old squares. */}
                    <div className="relative mb-3 aspect-[3/2] overflow-hidden rounded-xl bg-slate-100">
                      {place.photo ? (
                        <Image
                          src={place.photo}
                          alt={place.label}
                          fill
                          className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                          sizes="(max-width: 640px) 200px, 250px"
                          priority={index < 3}
                          loading={index >= 3 ? "lazy" : undefined}
                        />
                      ) : null}
                    </div>
                    <h3 className="text-[15px] font-semibold text-primary">{place.label}</h3>
                  </Link>
                </motion.div>
              </CarouselItem>
            ))}
          </CarouselContent>
        </Carousel>
      </div>
    </section>
  );
}
