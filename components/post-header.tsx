import CoverImage from "./cover-image";
import PostTitle from "./post-title";
import Categories from "./categories";
import PostHeaderAuthors from "./PostHeaderAuthors";
import SummarizeWithAI from "./SummarizeWithAI";
import PreferredSourceButton from "./PreferredSourceButton";
import { ReactNode } from "react";

export default function PostHeader({
  title,
  coverImage,
  date,
  author,
  categories,
  BlogWriter,
  BlogReviewer,
  TimeToRead,
  tags,
  breadcrumb,
}: {
  title?: any;
  coverImage?: any;
  date?: any;
  author?: any;
  categories?: any;
  BlogWriter?: any;
  BlogReviewer?: any;
  TimeToRead?: any;
  tags?: any;
  breadcrumb?: ReactNode;
}) {
  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,780px)_284px] xl:justify-center min-[1440px]:block">
      <div className="max-w-[780px] w-full mx-auto px-4 sm:px-6">
        {breadcrumb ? <div className="mt-2 mb-4 md:mt-4">{breadcrumb}</div> : null}
        {/* 1. Cover image — top banner with rounded corners (LCP element, priority=true) */}
        <div className="w-full rounded-xl overflow-hidden mb-8">
          <CoverImage title={title} coverImage={coverImage} priority={true} />
        </div>

        {/* 2. Category labels */}
        <div className="mb-2">
          <Categories categories={categories} />
        </div>

        {/* 3. Title */}
        <PostTitle>{title}</PostTitle>

        {/* 4. Author card + social share icons */}
        <div className="mb-8">
          <PostHeaderAuthors
            blogwriter={BlogWriter}
            blogreviewer={BlogReviewer}
            timetoRead={TimeToRead}
            date={date}
            tags={tags}
          />

          {/* 5. GEO / discovery row — Summarize-with-AI deep links + "Add as a
                 preferred source on Google", sharing one wrapping line. */}
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
            <SummarizeWithAI />
            <PreferredSourceButton />
          </div>
        </div>
      </div>
    </div>
  );
}
