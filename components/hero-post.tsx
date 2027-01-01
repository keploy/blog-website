import Avatar from "./avatar";
import Date from "./date";
import CoverImage from "./cover-image";
import Link from "next/link";
import { Post } from "../types/post";

interface Props extends Pick<Post, "title" | "date" | "excerpt" | "slug"> {
  coverImage: Post["featuredImage"];
  author: Post["ppmaAuthorName"];
  isCommunity?: boolean;
}

export default function HeroPost({
  title,
  coverImage,
  date,
  excerpt,
  author,
  slug,
  isCommunity,
}) {

  const basePath = isCommunity ? "/community" : "/technology";
  excerpt = excerpt.replace("Table of Contents", "");


  return (
<section>
  <div className="relative bg-gray-100 border border-gray-300 px-8 py-8 rounded-md lg:grid lg:grid-cols-2 lg:gap-x-8 mb-20 md:mb-28 content-center lg:group transition-all duration-500 hover:border-orange-500 hover:shadow-[0_0_10px_2px_rgba(255,165,0,0.6)] overflow-hidden">
    {/* Banner */}
<div className="absolute top-0 right-0 transform rotate-45 translate-x-[25%] translate-y-[90%] bg-orange-200 text-orange-800 text-[10px] font-bold py-0.5 w-[100px] flex justify-center items-center shadow-md">
  Latest Blog
</div>

    {/* Content */}
    <div className="mb-8 lg:mb-0">
      {/* Fixed aspect ratio: the source image's own dimensions can never
          change the hero's height. */}
      <div className="aspect-video w-full overflow-hidden rounded-md bg-gray-200">
        {coverImage && (
          <CoverImage
            title={title}
            coverImage={coverImage}
            slug={slug}
            isCommunity={isCommunity}
            imgClassName="h-full w-full object-cover"
            sizes="(max-width: 1024px) 100vw, 50vw"
          />
        )}
      </div>
    </div>
    <div className="flex flex-col justify-center gap-4">
      <h3 data-testid="hero-post-title" className="heading1 text-4xl lg:text-6xl font-bold leading-none">
        <Link
          href={`${basePath}/${slug}`}
          className="hero-title-link title-link bg-gradient-to-r from-orange-200 to-orange-100 bg-[length:0px_10px] bg-left-bottom bg-no-repeat transition-[background-size] duration-500 hover:bg-[length:100%_10px] group-hover:bg-[length:100%_10px]"
          dangerouslySetInnerHTML={{ __html: title }}
        ></Link>
      </h3>
      <div className="flex items-center gap-3">
        <Avatar author={author ? author : "Anonymous"} />
        <div className="divider h-1 w-1 shrink-0 rounded-full bg-orange-700"></div>
        <div className="text-sm whitespace-nowrap text-slate-600">
          <Date dateString={date} />
        </div>
      </div>
      <div
        className="body xl:text-md text-md leading-relaxed text-slate-600 line-clamp-3"
        dangerouslySetInnerHTML={{ __html: excerpt }}
      />
    </div>
  </div>
</section>

  );
}
