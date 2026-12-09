import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

// Import Swiper React components
import { Swiper, SwiperSlide } from "swiper/react";

// Import Swiper styles
import "swiper/css";
import "swiper/css/effect-coverflow";
import "swiper/css/pagination";

import "./swiper-carousel.css";

// import required modules
import { EffectCoverflow, Pagination } from "swiper/modules";

interface Props {
  gallery: string[];
}

export default function SwiperCarousel({ gallery }: Props) {
  const [activeImage, setActiveImage] = useState<string | null>(null);

  useEffect(() => {
    if (!activeImage) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActiveImage(null);
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [activeImage]);

  return (
    <>
      <Swiper
        effect={"coverflow"}
        grabCursor={true}
        centeredSlides={true}
        slidesPerView={"auto"}
        coverflowEffect={{
          rotate: 50,
          stretch: 0,
          depth: 100,
          modifier: 1,
          slideShadows: true,
        }}
        pagination={true}
        modules={[EffectCoverflow, Pagination]}
        className="mySwiper"
      >
        {gallery.map((image, index) => (
          <SwiperSlide key={image}>
            <button
              type="button"
              className="gallery-image-button"
              onClick={() => setActiveImage(image)}
              aria-label={`Ampliar imagen ${index + 1} de ${gallery.length}`}
            >
              <img src={image} alt={`Imagen ${index + 1} de la galería`} />
            </button>
          </SwiperSlide>
        ))}
      </Swiper>

      {activeImage &&
        createPortal(
          <div
            className="gallery-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label="Imagen ampliada de la galería"
            onClick={() => setActiveImage(null)}
          >
            <button
              type="button"
              className="gallery-lightbox-close"
              onClick={() => setActiveImage(null)}
              aria-label="Cerrar imagen ampliada"
              autoFocus
            >
              ×
            </button>
            <img
              src={activeImage}
              alt="Imagen ampliada de la galería"
              onClick={(event) => event.stopPropagation()}
            />
          </div>,
          document.body,
        )}
    </>
  );
}
